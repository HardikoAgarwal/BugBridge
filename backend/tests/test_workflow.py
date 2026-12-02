import pytest

from apps.tickets.models import ApprovalRequest, Ticket

pytestmark = pytest.mark.django_db


def move(client, ticket, to, reason=""):
    return client.post(f"/api/v1/tickets/{ticket.id}/status/", {"status": to, "reason": reason}, format="json")


def status_of(ticket):
    ticket.refresh_from_db()
    return ticket.status


def test_happy_path_open_to_closed_records_milestones(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    d, q = client_for(dev), client_for(qa)
    assert move(d, t, "IN_PROGRESS").status_code == 200
    assert move(d, t, "READY_FOR_QA").data["status"] == "READY_FOR_QA"
    assert move(q, t, "VERIFIED").status_code == 409  # verifying is closing: there is no separate step
    res = move(q, t, "CLOSED")
    assert res.data["is_closed"] is True and res.data["verified_at"]  # closing a ready fix verifies it
    t.refresh_from_db()
    assert all([t.first_started_at, t.ready_for_qa_at, t.verified_at, t.closed_at])
    assert [a.data["to"] for a in t.activity.filter(kind="STATUS_CHANGED")] == ["IN_PROGRESS", "READY_FOR_QA", "CLOSED"]


def test_developer_cannot_verify_close_or_skip_steps(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    d = client_for(dev)
    assert move(d, t, "READY_FOR_QA").status_code == 409  # must start first
    move(d, t, "IN_PROGRESS")
    for bad in ("VERIFIED", "CLOSED", "WONT_FIX", "REOPENED"):
        assert move(d, t, bad).status_code == 409, bad
    assert status_of(t) == "IN_PROGRESS"


def test_only_assignees_can_move_status(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa, assignee=dev)
    res = move(client_for(dev2), t, "IN_PROGRESS")
    assert res.status_code == 404  # a bug assigned to someone else is not even visible to them


def test_starting_a_pool_ticket_picks_it_up(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa)
    res = move(client_for(dev), t, "IN_PROGRESS")
    assert res.status_code == 200
    assert [a["user"]["id"] for a in res.data["assignees"]] == [dev.id]
    assert t.activity.filter(kind="PICKED_UP").exists()


def test_cannot_start_pool_ticket_outside_project(client_for, qa, dev2, project, make_ticket):
    t = make_ticket(project, qa)
    assert move(client_for(dev2), t, "IN_PROGRESS").status_code == 404


def test_reopen_needs_reason_and_counts(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    move(client_for(dev), t, "IN_PROGRESS")
    move(client_for(dev), t, "READY_FOR_QA")
    q = client_for(qa)
    res = move(q, t, "REOPENED")
    assert res.status_code == 400 and res.data["error"]["code"] == "reason_required"
    res = move(q, t, "REOPENED", "Still crashes on iOS")
    assert res.status_code == 200 and res.data["reopen_count"] == 1
    # The developer can pick it up again and the ticket can go round once more.
    move(client_for(dev), t, "IN_PROGRESS")
    move(client_for(dev), t, "READY_FOR_QA")
    move(q, t, "REOPENED", "Another edge case")
    t.refresh_from_db()
    assert t.reopen_count == 2 and t.ready_for_qa_at is not None


def test_qa_can_close_directly_and_reopen_closed(client_for, qa, project, make_ticket):
    t = make_ticket(project, qa)
    q = client_for(qa)
    assert move(q, t, "CLOSED").status_code == 200
    assert Ticket.objects.get(pk=t.pk).closed_at is not None
    assert move(q, t, "OPEN").status_code == 409
    res = move(q, t, "REOPENED", "Came back")
    assert res.status_code == 200
    assert Ticket.objects.get(pk=t.pk).closed_at is None


def test_unknown_status_rejected(client_for, qa, project, make_ticket):
    t = make_ticket(project, qa)
    assert move(client_for(qa), t, "BANANA").status_code == 400


def test_archived_project_freezes_status(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    project.is_archived = True
    project.save()
    assert move(client_for(dev), t, "IN_PROGRESS").status_code == 409


def test_allowed_moves_are_exposed_per_viewer(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    assert client_for(dev).get(f"/api/v1/tickets/{t.id}/").data["allowed_moves"] == ["IN_PROGRESS"]
    assert "CLOSED" in client_for(qa).get(f"/api/v1/tickets/{t.id}/").data["allowed_moves"]


# ---- approvals ---------------------------------------------------------------------------------

def ask(client, ticket, kind, reason="Because", **extra):
    return client.post(f"/api/v1/tickets/{ticket.id}/approvals/", {"kind": kind, "reason": reason, **extra}, format="json")


def decide(client, ticket, approval_id, approve, note=""):
    return client.post(f"/api/v1/tickets/{ticket.id}/approvals/{approval_id}/decide/", {"approve": approve, "note": note}, format="json")


def test_wont_fix_request_approved_closes_ticket(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    res = ask(client_for(dev), t, "WONT_FIX", "Works as designed")
    assert res.status_code == 201
    assert client_for(dev).get(f"/api/v1/tickets/{t.id}/").data["pending_approval"]["kind"] == "WONT_FIX"
    assert decide(client_for(qa), t, res.data["id"], True).status_code == 200
    t.refresh_from_db()
    assert t.status == "WONT_FIX" and t.closed_at is not None
    assert ApprovalRequest.objects.get().state == "APPROVED"


def test_rejected_request_leaves_ticket_alone_and_needs_a_note(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    a = ask(client_for(dev), t, "NEEDS_INFO", "Which browser?").data["id"]
    assert decide(client_for(qa), t, a, False).status_code == 400
    assert decide(client_for(qa), t, a, False, "Chrome 120").status_code == 200
    assert status_of(t) == "OPEN"
    assert decide(client_for(qa), t, a, True).status_code == 409  # already decided


def test_needs_info_approved_then_developer_resumes(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    a = ask(client_for(dev), t, "NEEDS_INFO", "Need steps").data["id"]
    decide(client_for(qa), t, a, True)
    assert status_of(t) == "NEEDS_INFO"
    assert move(client_for(dev), t, "IN_PROGRESS").status_code == 200


def test_duplicate_must_reference_same_project_ticket(client_for, qa, dev, project, make_ticket):
    from apps.projects.models import Project

    t = make_ticket(project, qa, assignee=dev)
    other = Project.objects.create(name="Other", key="OTH")
    foreign = make_ticket(other, qa)
    d = client_for(dev)
    assert ask(d, t, "DUPLICATE").status_code == 400
    assert ask(d, t, "DUPLICATE", duplicate_of=t.id).status_code == 400
    assert ask(d, t, "DUPLICATE", duplicate_of=foreign.id).status_code == 400
    original = make_ticket(project, qa)
    res = ask(d, t, "DUPLICATE", duplicate_of=original.id)
    assert res.status_code == 201 and res.data["duplicate_of_key"] == original.key


def test_one_pending_request_and_it_blocks_developer_moves(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    d = client_for(dev)
    ask(d, t, "WONT_FIX")
    assert ask(d, t, "NEEDS_INFO").status_code == 409
    assert move(d, t, "IN_PROGRESS").data["error"]["code"] == "approval_pending"


def test_request_needs_reason_and_assignee_and_qa_decides(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa, assignee=dev)
    assert ask(client_for(dev), t, "WONT_FIX", reason=" ").status_code == 400
    assert ask(client_for(dev2), t, "WONT_FIX").status_code == 404  # not their bug, so not visible to them
    a = ask(client_for(dev), t, "WONT_FIX").data["id"]
    assert decide(client_for(dev), t, a, True).status_code == 403  # developers can't approve their own requests


def test_qa_status_change_supersedes_pending_request(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    ask(client_for(dev), t, "WONT_FIX")
    move(client_for(qa), t, "CLOSED")
    assert ApprovalRequest.objects.get().state == "REJECTED"


def test_pending_approval_filter(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    make_ticket(project, qa)
    ask(client_for(dev), t, "WONT_FIX")
    rows = client_for(qa).get("/api/v1/tickets/?pending_approval=true").data["results"]
    assert [r["id"] for r in rows] == [t.id]


def test_needs_attention_filter(client_for, qa, dev, project, make_ticket):
    ready = make_ticket(project, qa, assignee=dev)
    asked = make_ticket(project, qa, assignee=dev)
    make_ticket(project, qa)  # plain open bug: not in the inbox
    move(client_for(dev), ready, "IN_PROGRESS")
    assert move(client_for(dev), ready, "READY_FOR_QA").status_code == 200
    ask(client_for(dev), asked, "WONT_FIX")
    rows = client_for(qa).get("/api/v1/tickets/?needs_attention=true").data["results"]
    assert {r["id"] for r in rows} == {ready.id, asked.id}
