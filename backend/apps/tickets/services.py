"""Ticket creation, assignment and workflow rules. Views stay thin; every state change goes through here.

A ticket can have several assignees (say a frontend and a backend developer). Each marks their own part
ready; the ticket moves to Ready for QA once every assignee has.
"""

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import Role
from apps.projects.models import Project, ProjectMember
from apps.realtime import broadcast
from apps.realtime.groups import QA_GROUP, project_group, user_group
from common.exceptions import DomainError

from . import workflow
from .models import CLOSED_STATUSES, ApprovalRequest, Attachment, Comment, Ticket, TicketActivity, TicketAssignment

def _log(ticket, actor, kind, **data):
    return TicketActivity.objects.create(ticket=ticket, actor=actor, kind=kind, data=data)


def _slack(ticket, event, actor=None, **extra):
    from apps.notifications.tasks import notify

    notify(ticket, event, actor, **extra)


def assignee_ids(ticket) -> list[int]:
    return list(TicketAssignment.objects.filter(ticket=ticket).values_list("user_id", flat=True))


def _notify(ticket, *extra_user_ids):
    groups = [QA_GROUP, project_group(ticket.project_id)]
    groups += [user_group(uid) for uid in (*assignee_ids(ticket), *extra_user_ids) if uid]
    broadcast.publish(groups, {"event": "ticket.changed", "ticket": ticket.id, "project": ticket.project_id})


def _locked(ticket_id) -> Ticket:
    return Ticket.objects.select_for_update().select_related("project").get(pk=ticket_id)


def _ensure_workable(ticket: Ticket):
    if ticket.project.is_archived:
        raise DomainError("This project is archived. Unarchive it to change its tickets.", code="project_archived")
    if ticket.status in CLOSED_STATUSES:
        raise DomainError("This ticket is closed.", code="ticket_closed")


def _require_assignable(project: Project, user):
    if user.role != Role.DEVELOPER or not user.is_active:
        raise DomainError("Tickets can only be assigned to active developers.", code="invalid_assignee", status_code=400)
    if not ProjectMember.objects.filter(project=project, user=user).exists():
        raise DomainError(f"{user.full_name} isn't a member of {project.name}.", code="not_a_member", status_code=400)


def _normalise(entries):
    """Accept users or (user, label) pairs; reject the same person twice."""
    out, seen = [], set()
    for entry in entries or ():
        user, label = entry if isinstance(entry, tuple) else (entry, "")
        if user.pk in seen:
            raise DomainError("Each developer can only be listed once.", code="duplicate_assignee", status_code=400)
        seen.add(user.pk)
        out.append((user, (label or "").strip()[:40]))
    return out


def _sync_assignees(ticket: Ticket, entries, actor, *, quiet=False) -> tuple[list, list]:
    """Make the ticket's assignees exactly `entries`. Returns (added, removed) users and logs the change."""
    entries = _normalise(entries)
    for user, _ in entries:
        _require_assignable(ticket.project, user)
    current = {a.user_id: a for a in ticket.assignments.select_related("user")}
    wanted = {u.pk: (u, label) for u, label in entries}
    now = timezone.now()
    added, removed, relabelled = [], [], False
    for uid, assignment in current.items():
        if uid not in wanted:
            removed.append(assignment.user)
            assignment.delete()
    for uid, (user, label) in wanted.items():
        if uid in current:
            if current[uid].label != label:
                current[uid].label = label
                current[uid].save(update_fields=["label"])
                relabelled = True
        else:
            TicketAssignment.objects.create(ticket=ticket, user=user, label=label, assigned_by=actor, assigned_at=now)
            added.append(user)
    if not (added or removed or relabelled):
        return [], []
    fields = ["updated_at"]
    if added:
        ticket.unassigned_reminded_at = None
        fields.append("unassigned_reminded_at")
        ticket.assigned_at = now
        fields.append("assigned_at")
        if ticket.first_assigned_at is None:
            ticket.first_assigned_at = now
            fields.append("first_assigned_at")
    if not wanted and ticket.status == Ticket.Status.IN_PROGRESS:
        ticket.status = Ticket.Status.OPEN  # nobody is working on it any more
        fields.append("status")
    elif added and ticket.status == Ticket.Status.READY_FOR_QA:
        ticket.status = Ticket.Status.IN_PROGRESS  # a new person means there is work left
        fields.append("status")
    ticket.save(update_fields=fields)
    if quiet:
        return added, removed
    describe = lambda u: {"id": u.pk, "name": u.full_name, "label": wanted[u.pk][1] if u.pk in wanted else ""}  # noqa: E731
    _log(ticket, actor, TicketActivity.Kind.ASSIGNED if added else TicketActivity.Kind.UNASSIGNED,
         added=[describe(u) for u in added], removed=[describe(u) for u in removed], relabelled=relabelled)
    return added, removed


def _maybe_ready(ticket: Ticket, actor):
    """Move to Ready for QA once every remaining assignee has marked their part done."""
    if ticket.status != Ticket.Status.IN_PROGRESS:
        return
    parts = list(ticket.assignments.all())
    if parts and all(p.part_done_at for p in parts):
        _apply_status(ticket, Ticket.Status.READY_FOR_QA, actor)
        _slack(ticket, "status", actor, to=Ticket.Status.READY_FOR_QA, reason="")


@transaction.atomic
def create_ticket(*, reporter, project: Project, assignees=(), **fields) -> Ticket:
    # Lock the project row so two simultaneous reports can't be handed the same number.
    project = Project.objects.select_for_update().get(pk=project.pk)
    if project.is_archived:
        raise DomainError("This project is archived, so it can't take new tickets.", code="project_archived")
    entries = _normalise(assignees)
    for user, _ in entries:
        _require_assignable(project, user)
    project.ticket_counter += 1
    project.save(update_fields=["ticket_counter"])
    ticket = Ticket.objects.create(project=project, number=project.ticket_counter, reporter=reporter, **fields)
    _log(ticket, reporter, TicketActivity.Kind.CREATED)
    _sync_assignees(ticket, entries, reporter)
    _notify(ticket)
    _slack(ticket, "created", reporter)
    return ticket


@transaction.atomic
def assign(ticket_id, *, assignees, actor) -> Ticket:
    """QA sets the full list of people on a ticket. An empty list returns it to the pool."""
    ticket = _locked(ticket_id)
    _ensure_workable(ticket)
    before = assignee_ids(ticket)
    added, removed = _sync_assignees(ticket, assignees, actor)
    if added or removed:
        _notify(ticket, *before)
        _slack(ticket, "assigned" if added else "unassigned", actor)
        _maybe_ready(ticket, actor)
    return ticket


@transaction.atomic
def pick_up(ticket_id, *, user) -> Ticket:
    """A developer takes an unassigned ticket in one of their projects."""
    ticket = _locked(ticket_id)
    if not ProjectMember.objects.filter(project=ticket.project, user=user).exists():
        raise DomainError("You're not a member of this project.", code="not_a_member", status_code=403)
    _ensure_workable(ticket)
    if ticket.assignments.exists():
        # Someone beat them to it (or QA assigned it); tell them plainly rather than silently joining.
        raise DomainError("This ticket already has an assignee. Ask QA to add you if you should help.", code="already_assigned")
    _sync_assignees(ticket, [user], user, quiet=True)  # one entry for a pick-up: PICKED_UP, not also ASSIGNED
    _log(ticket, user, TicketActivity.Kind.PICKED_UP, assignee=user.id, assignee_name=user.full_name)
    _notify(ticket, user.id)
    _slack(ticket, "picked_up", user)
    return ticket


@transaction.atomic
def release(ticket_id, *, actor, reason: str, user=None) -> Ticket:
    """QA takes one developer (or everyone) off a bug and gives the reason. Developers cannot walk away from a bug themselves:
    if they can't continue they ask QA, who decides who works on what."""
    if actor.role == Role.DEVELOPER:
        raise DomainError("Only QA can take someone off a bug. Ask QA to reassign it.", code="not_allowed", status_code=403)
    reason = (reason or "").strip()
    if not reason:
        raise DomainError("Say why, so the team can read it on the timeline.", code="reason_required", status_code=400)
    ticket = _locked(ticket_id)
    _ensure_workable(ticket)
    mine = {a.user_id: a for a in ticket.assignments.all()}
    if not mine:
        raise DomainError("This ticket isn't assigned to anyone.", code="not_assigned")
    leaving = {user.pk} if user is not None else set(mine)
    if not leaving <= set(mine):
        raise DomainError("That developer isn't on this ticket.", code="not_assignee", status_code=400)
    keep = [(a.user, a.label) for uid, a in mine.items() if uid not in leaving]
    names = [mine[uid].user.full_name for uid in leaving]
    _sync_assignees(ticket, keep, actor, quiet=True)
    _log(ticket, actor, TicketActivity.Kind.RELEASED, reason=reason, names=names)
    _notify(ticket, *leaving)
    _slack(ticket, "released", actor, reason=reason)
    _maybe_ready(ticket, actor)
    return ticket


def release_all_for_member(project: Project, user_id: int, *, actor):
    """Called when a developer leaves a project: they come off every unfinished ticket there."""
    rows = TicketAssignment.objects.filter(ticket__project=project, user_id=user_id).exclude(ticket__status__in=CLOSED_STATUSES)
    for ticket in Ticket.objects.filter(pk__in=rows.values("ticket_id")).select_for_update():
        keep = [(a.user, a.label) for a in ticket.assignments.select_related("user") if a.user_id != user_id]
        _sync_assignees(ticket, keep, actor)
        _notify(ticket, user_id)


@transaction.atomic
def update_ticket(ticket_id, *, actor, **fields) -> Ticket:
    ticket = _locked(ticket_id)
    if ticket.project.is_archived:
        raise DomainError("This project is archived. Unarchive it to change its tickets.", code="project_archived")
    changed = {k: v for k, v in fields.items() if getattr(ticket, k) != v}
    if not changed:
        return ticket
    for key, value in changed.items():
        setattr(ticket, key, value)
    ticket.save(update_fields=[*changed, "updated_at"])
    _log(ticket, actor, TicketActivity.Kind.EDITED, fields=sorted(changed))
    _notify(ticket)
    return ticket


# ---- status workflow ---------------------------------------------------------------------------

def _apply_status(ticket: Ticket, to: str, actor, reason: str = ""):
    now = timezone.now()
    old = ticket.status
    ticket.status = to
    fields = ["status", "updated_at"]
    if to == Ticket.Status.IN_PROGRESS and ticket.first_started_at is None:
        ticket.first_started_at = now
        fields.append("first_started_at")
    if to == Ticket.Status.READY_FOR_QA and ticket.ready_for_qa_at is None:
        # First hand-off to QA: later rounds after a reopen are visible in the activity feed.
        ticket.ready_for_qa_at = now
        fields.append("ready_for_qa_at")
    if to == Ticket.Status.VERIFIED:
        ticket.verified_at = now
        fields.append("verified_at")
    if to in CLOSED_STATUSES:
        ticket.closed_at = now
        fields.append("closed_at")
        if to == Ticket.Status.CLOSED and old in (Ticket.Status.READY_FOR_QA, Ticket.Status.VERIFIED) and ticket.verified_at is None:
            # Closing a fix that was waiting on QA is verifying it.
            ticket.verified_at = now
            fields.append("verified_at")
    elif old in CLOSED_STATUSES:
        ticket.closed_at = None
        fields.append("closed_at")
    if to == Ticket.Status.REOPENED:
        ticket.reopen_count += 1
        ticket.verified_at = None
        fields += ["reopen_count", "verified_at"]
        ticket.assignments.update(part_done_at=None)  # everyone has another round to do
        ticket.overdue_reminded_at = None  # the clock restarts, so the overdue reminder can fire again
        fields.append("overdue_reminded_at")
    ticket.save(update_fields=list(dict.fromkeys(fields)))
    _log(ticket, actor, TicketActivity.Kind.STATUS_CHANGED, **{"from": old, "to": to, "reason": reason})


@transaction.atomic
def change_status(ticket_id, *, to: str, actor, reason: str = "") -> Ticket:
    ticket = _locked(ticket_id)
    if ticket.project.is_archived:
        raise DomainError("This project is archived. Unarchive it to change its tickets.", code="project_archived")
    if to not in Ticket.Status.values:
        raise DomainError("Unknown status.", code="invalid_status", status_code=400)
    reason = (reason or "").strip()
    developer = actor.role == Role.DEVELOPER
    parts = {a.user_id: a for a in ticket.assignments.all()}

    if developer and not parts and to == Ticket.Status.IN_PROGRESS and ticket.status in workflow.DEVELOPER_MOVES:
        # Starting work on a pool ticket is picking it up.
        if not ProjectMember.objects.filter(project=ticket.project, user=actor).exists():
            raise DomainError("You're not a member of this project.", code="not_a_member", status_code=403)
        _sync_assignees(ticket, [actor], actor, quiet=True)
        _log(ticket, actor, TicketActivity.Kind.PICKED_UP, assignee=actor.id, assignee_name=actor.full_name)
        _slack(ticket, "picked_up", actor)
        parts = {a.user_id: a for a in ticket.assignments.all()}
    elif developer and actor.id not in parts:
        raise DomainError("Only the assignees can change this ticket's status.", code="not_assignee", status_code=403)

    if developer and ticket.approvals.filter(state=ApprovalRequest.State.PENDING).exists():
        raise DomainError("This ticket is waiting on QA's decision on a request.", code="approval_pending")
    if to not in workflow.allowed_moves(ticket, actor):
        raise DomainError(
            f"A ticket that is {Ticket.Status(ticket.status).label.lower()} can't move to {Ticket.Status(to).label.lower()} "
            f"{'for you' if developer else 'directly'}.",
            code="invalid_transition",
        )

    if developer and to == Ticket.Status.READY_FOR_QA:
        # "My part is ready." The ticket itself only moves when every assignee has said so.
        mine = parts[actor.id]
        mine.part_done_at = timezone.now()
        mine.save(update_fields=["part_done_at"])
        ticket.save(update_fields=["updated_at"])
        _log(ticket, actor, TicketActivity.Kind.PART_READY, label=mine.label)
        _notify(ticket)
        _maybe_ready(ticket, actor)
        return ticket
    if to in workflow.REASON_REQUIRED and not reason:
        raise DomainError("Explain what still doesn't work so the developer can fix it.", code="reason_required", status_code=400)

    # A QA decision overtakes any request still waiting.
    ticket.approvals.filter(state=ApprovalRequest.State.PENDING).update(
        state=ApprovalRequest.State.REJECTED, decision_note="Superseded by a status change.", decided_at=timezone.now(), decided_by=actor
    )
    was_ready = ticket.status == Ticket.Status.READY_FOR_QA
    _apply_status(ticket, to, actor, reason)
    _notify(ticket)
    _slack(ticket, "status", actor, to=to, reason=reason, verified=was_ready and to == Ticket.Status.CLOSED)
    return ticket


# ---- approvals ---------------------------------------------------------------------------------

@transaction.atomic
def request_approval(ticket_id, *, actor, kind: str, reason: str, duplicate_of=None) -> ApprovalRequest:
    ticket = _locked(ticket_id)
    _ensure_workable(ticket)
    if kind not in ApprovalRequest.Kind.values:
        raise DomainError("Unknown request type.", code="invalid_kind", status_code=400)
    if actor.role == Role.DEVELOPER and not ticket.assignments.filter(user=actor).exists():
        raise DomainError("Only the assignees can ask for this.", code="not_assignee", status_code=403)
    reason = (reason or "").strip()
    if not reason:
        raise DomainError("Give QA the reason for this request.", code="reason_required", status_code=400)
    if kind == ApprovalRequest.Kind.DUPLICATE:
        if duplicate_of is None or duplicate_of.pk == ticket.pk or duplicate_of.project_id != ticket.project_id:
            raise DomainError("Pick the original ticket from the same project.", code="invalid_duplicate", status_code=400)
    else:
        duplicate_of = None
    if ticket.approvals.filter(state=ApprovalRequest.State.PENDING).exists():
        raise DomainError("There is already a request waiting for QA.", code="approval_pending")
    approval = ApprovalRequest.objects.create(ticket=ticket, kind=kind, reason=reason, duplicate_of=duplicate_of, requested_by=actor)
    label = approval.get_kind_display()
    _log(ticket, actor, TicketActivity.Kind.APPROVAL_REQUESTED, approval=approval.id, request_kind=kind, kind_label=label, reason=reason,
         duplicate_of=duplicate_of.pk if duplicate_of else None, duplicate_key=duplicate_of.key if duplicate_of else None)
    _notify(ticket)
    _slack(ticket, "approval_requested", actor, kind_label=label, reason=reason)
    return approval


@transaction.atomic
def decide_approval(ticket_id, approval_id, *, actor, approve: bool, note: str = "") -> ApprovalRequest:
    ticket = _locked(ticket_id)
    approval = ApprovalRequest.objects.select_for_update().filter(pk=approval_id, ticket=ticket).first()
    if approval is None:
        raise DomainError("That request doesn't exist.", code="not_found", status_code=404)
    if approval.state != ApprovalRequest.State.PENDING:
        raise DomainError("This request has already been decided.", code="already_decided")
    note = (note or "").strip()
    if not approve and not note:
        raise DomainError("Tell the developer why you're declining.", code="reason_required", status_code=400)
    if approve:
        _ensure_workable(ticket)
        _apply_status(ticket, approval.kind, actor, approval.reason)
    approval.state = ApprovalRequest.State.APPROVED if approve else ApprovalRequest.State.REJECTED
    approval.decided_by, approval.decision_note, approval.decided_at = actor, note, timezone.now()
    approval.save(update_fields=["state", "decided_by", "decision_note", "decided_at"])
    label = approval.get_kind_display()
    _log(ticket, actor, TicketActivity.Kind.APPROVAL_DECIDED, approval=approval.id, request_kind=approval.kind, kind_label=label, approved=approve, note=note)
    _notify(ticket, approval.requested_by_id)
    _slack(ticket, "approval_decided", actor, kind_label=label, approved=approve, note=note, requester_id=approval.requested_by_id)
    return approval


# ---- comments & attachments --------------------------------------------------------------------

def validate_files(files):
    from django.conf import settings

    if len(files) > settings.ATTACHMENT_MAX_FILES:
        raise DomainError(f"Attach at most {settings.ATTACHMENT_MAX_FILES} files at a time.", code="too_many_files", status_code=400)
    for f in files:
        if f.size > settings.ATTACHMENT_MAX_BYTES:
            raise DomainError(f"{f.name} is larger than {settings.ATTACHMENT_MAX_BYTES // (1024 * 1024)} MB.", code="file_too_large", status_code=400)
        if f.content_type not in settings.ATTACHMENT_ALLOWED_TYPES:
            raise DomainError(f"{f.name}: this file type isn't allowed (images, video, PDF, text and JSON are).", code="file_type", status_code=400)


def _store(ticket, user, files, comment=None):
    return [
        Attachment.objects.create(ticket=ticket, comment=comment, uploaded_by=user, file=f, original_name=f.name[:255], content_type=f.content_type, size=f.size)
        for f in files
    ]


@transaction.atomic
def add_comment(ticket_id, *, author, body: str, files=()) -> Comment:
    files = list(files)
    body = (body or "").strip()
    if not body and not files:
        raise DomainError("Write a message or attach a file.", code="empty_comment", status_code=400)
    validate_files(files)
    ticket = _locked(ticket_id)
    comment = Comment.objects.create(ticket=ticket, author=author, body=body)
    _store(ticket, author, files, comment=comment)
    Ticket.objects.filter(pk=ticket.pk).update(updated_at=timezone.now())
    _notify(ticket, ticket.reporter_id)
    return comment


@transaction.atomic
def add_attachments(ticket_id, *, user, files) -> list[Attachment]:
    files = list(files)
    if not files:
        raise DomainError("Choose at least one file.", code="no_files", status_code=400)
    validate_files(files)
    ticket = _locked(ticket_id)
    saved = _store(ticket, user, files)
    _log(ticket, user, TicketActivity.Kind.ATTACHED, names=[a.original_name for a in saved])
    _notify(ticket)
    return saved


@transaction.atomic
def delete_attachment(ticket_id, attachment_id, *, actor) -> None:
    """Remove a file from a bug. QA can remove any; a developer only the files they added."""
    ticket = _locked(ticket_id)
    if ticket.project.is_archived:
        raise DomainError("This project is archived. Unarchive it to change its tickets.", code="project_archived")
    attachment = Attachment.objects.filter(pk=attachment_id, ticket=ticket).first()
    if attachment is None:
        raise DomainError("That file doesn't exist.", code="not_found", status_code=404)
    if actor.role == Role.DEVELOPER and attachment.uploaded_by_id != actor.id:
        raise DomainError("You can only remove files you added.", code="not_uploader", status_code=403)
    name, storage, path = attachment.original_name, attachment.file.storage, attachment.file.name
    attachment.delete()
    # Only touch storage once the database change is committed.
    transaction.on_commit(lambda: storage.delete(path))
    _log(ticket, actor, TicketActivity.Kind.DETACHED, names=[name])
    _notify(ticket)
