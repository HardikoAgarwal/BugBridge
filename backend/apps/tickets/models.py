from django.conf import settings
from django.db import models
from django.utils import timezone


class Ticket(models.Model):
    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        IN_PROGRESS = "IN_PROGRESS", "In progress"
        READY_FOR_QA = "READY_FOR_QA", "Ready for QA"
        VERIFIED = "VERIFIED", "Verified"
        REOPENED = "REOPENED", "Reopened"
        NEEDS_INFO = "NEEDS_INFO", "Needs info"
        CLOSED = "CLOSED", "Closed"
        WONT_FIX = "WONT_FIX", "Won't fix"
        DUPLICATE = "DUPLICATE", "Duplicate"

    class Priority(models.TextChoices):
        LOW = "LOW", "Low"
        MEDIUM = "MEDIUM", "Medium"
        HIGH = "HIGH", "High"
        CRITICAL = "CRITICAL", "Critical"

    class Severity(models.TextChoices):
        MINOR = "MINOR", "Minor"
        MAJOR = "MAJOR", "Major"
        BLOCKER = "BLOCKER", "Blocker"

    class Environment(models.TextChoices):
        DEV = "DEV", "Development"
        STAGING = "STAGING", "Staging"
        PROD = "PROD", "Production"

    project = models.ForeignKey("projects.Project", on_delete=models.PROTECT, related_name="tickets")
    number = models.PositiveIntegerField(editable=False)

    title = models.CharField(max_length=200)
    description = models.TextField()
    priority = models.CharField(max_length=10, choices=Priority.choices, default=Priority.MEDIUM)
    severity = models.CharField(max_length=10, choices=Severity.choices, default=Severity.MAJOR)
    environment = models.CharField(max_length=10, choices=Environment.choices, blank=True)
    steps_to_reproduce = models.TextField(blank=True)
    expected_result = models.TextField(blank=True)
    actual_result = models.TextField(blank=True)
    build_version = models.CharField(max_length=60, blank=True)

    status = models.CharField(max_length=14, choices=Status.choices, default=Status.OPEN, db_index=True)
    reporter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="reported_tickets")
    # Several people can work one ticket (e.g. a frontend and a backend developer). Each has their own
    # assignment row carrying an optional label and when they marked their part ready.
    assignees = models.ManyToManyField(settings.AUTH_USER_MODEL, through="TicketAssignment", through_fields=("ticket", "user"), related_name="assigned_tickets")

    # Milestones for analytics (time to pick up, to ready-for-QA, end to end, reopen rate).
    created_at = models.DateTimeField(default=timezone.now, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)
    first_assigned_at = models.DateTimeField(null=True, blank=True)
    assigned_at = models.DateTimeField(null=True, blank=True)
    first_started_at = models.DateTimeField(null=True, blank=True)
    ready_for_qa_at = models.DateTimeField(null=True, blank=True)
    verified_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    reopen_count = models.PositiveSmallIntegerField(default=0)

    # Reminder bookkeeping: each reminder goes out once per round (cleared on reopen / when someone is assigned).
    overdue_reminded_at = models.DateTimeField(null=True, blank=True)
    unassigned_reminded_at = models.DateTimeField(null=True, blank=True)

    # Slack thread for this ticket, so later updates reply in-thread (Phase 5).
    slack_thread_ts = models.CharField(max_length=40, blank=True)

    class Meta:
        ordering = ("-created_at", "-id")
        constraints = [models.UniqueConstraint(fields=("project", "number"), name="uniq_ticket_number_per_project")]
        indexes = [models.Index(fields=("project", "status"))]

    @property
    def key(self) -> str:
        return f"{self.project.key}-{self.number}"

    def __str__(self):
        return f"{self.key} {self.title}"


class TicketAssignment(models.Model):
    ticket = models.ForeignKey(Ticket, on_delete=models.CASCADE, related_name="assignments")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="ticket_assignments")
    label = models.CharField(max_length=40, blank=True, help_text="Their part of the work, e.g. Frontend or Backend.")
    assigned_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    assigned_at = models.DateTimeField(default=timezone.now)
    part_done_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("assigned_at", "id")
        constraints = [models.UniqueConstraint(fields=("ticket", "user"), name="uniq_ticket_assignee")]


# Tickets that are finished: they no longer count as open work and can't be (re)assigned.
CLOSED_STATUSES = (Ticket.Status.CLOSED, Ticket.Status.WONT_FIX, Ticket.Status.DUPLICATE)


class TicketActivity(models.Model):
    """Append-only history of what happened to a ticket. Phase 3 adds status changes and comments to the same feed."""

    class Kind(models.TextChoices):
        CREATED = "CREATED", "Created"
        ASSIGNED = "ASSIGNED", "Assigned"
        UNASSIGNED = "UNASSIGNED", "Unassigned"
        PICKED_UP = "PICKED_UP", "Picked up"
        RELEASED = "RELEASED", "Released"
        EDITED = "EDITED", "Edited"
        STATUS_CHANGED = "STATUS_CHANGED", "Status changed"
        APPROVAL_REQUESTED = "APPROVAL_REQUESTED", "Approval requested"
        APPROVAL_DECIDED = "APPROVAL_DECIDED", "Approval decided"
        ATTACHED = "ATTACHED", "Attached"
        PART_READY = "PART_READY", "Part ready"
        DETACHED = "DETACHED", "File removed"

    ticket = models.ForeignKey(Ticket, on_delete=models.CASCADE, related_name="activity")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    kind = models.CharField(max_length=24, choices=Kind.choices)
    data = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ("created_at", "id")


class Comment(models.Model):
    ticket = models.ForeignKey(Ticket, on_delete=models.CASCADE, related_name="comments")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    body = models.TextField()
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ("created_at", "id")


class ApprovalRequest(models.Model):
    """A developer asks QA to close a ticket as won't fix / duplicate, or to flag it as needing more info."""

    class Kind(models.TextChoices):
        WONT_FIX = "WONT_FIX", "Won't fix"
        DUPLICATE = "DUPLICATE", "Duplicate"
        NEEDS_INFO = "NEEDS_INFO", "Needs info"

    class State(models.TextChoices):
        PENDING = "PENDING", "Pending"
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"

    ticket = models.ForeignKey(Ticket, on_delete=models.CASCADE, related_name="approvals")
    kind = models.CharField(max_length=12, choices=Kind.choices)
    state = models.CharField(max_length=10, choices=State.choices, default=State.PENDING, db_index=True)
    reason = models.TextField()
    duplicate_of = models.ForeignKey(Ticket, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    decided_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    decision_note = models.TextField(blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at", "-id")
        constraints = [
            models.UniqueConstraint(fields=("ticket",), condition=models.Q(state="PENDING"), name="one_pending_approval_per_ticket")
        ]


def attachment_path(instance, filename):
    return f"tickets/{instance.ticket_id}/{timezone.now():%Y%m%d%H%M%S}-{filename}"


class Attachment(models.Model):
    ticket = models.ForeignKey(Ticket, on_delete=models.CASCADE, related_name="attachments")
    comment = models.ForeignKey(Comment, null=True, blank=True, on_delete=models.CASCADE, related_name="attachments")
    uploaded_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    file = models.FileField(upload_to=attachment_path, max_length=300)
    original_name = models.CharField(max_length=255)
    content_type = models.CharField(max_length=100)
    size = models.PositiveIntegerField()
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ("created_at", "id")
