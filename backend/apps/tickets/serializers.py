from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.accounts.models import Role
from apps.accounts.serializers import UserBriefSerializer
from apps.projects.models import Project
from apps.projects.serializers import ProjectBriefSerializer

from . import workflow
from .models import CLOSED_STATUSES, ApprovalRequest, Attachment, Comment, Ticket, TicketActivity, TicketAssignment

User = get_user_model()

EDITABLE_FIELDS = (
    "title", "description", "priority", "severity", "environment",
    "steps_to_reproduce", "expected_result", "actual_result", "build_version",
)


class AttachmentSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()
    uploaded_by = UserBriefSerializer(read_only=True)

    class Meta:
        model = Attachment
        fields = ("id", "original_name", "content_type", "size", "url", "uploaded_by", "created_at", "comment")

    def get_url(self, attachment) -> str:
        url = attachment.file.url
        request = self.context.get("request")
        return request.build_absolute_uri(url) if request and url.startswith("/") else url


class ApprovalSerializer(serializers.ModelSerializer):
    requested_by = UserBriefSerializer(read_only=True)
    decided_by = UserBriefSerializer(read_only=True)
    duplicate_of_key = serializers.SerializerMethodField()
    kind_label = serializers.CharField(source="get_kind_display", read_only=True)

    class Meta:
        model = ApprovalRequest
        fields = ("id", "kind", "kind_label", "state", "reason", "duplicate_of", "duplicate_of_key", "requested_by",
                  "decided_by", "decision_note", "created_at", "decided_at")

    def get_duplicate_of_key(self, approval):
        return approval.duplicate_of.key if approval.duplicate_of_id else None


class AssigneeSerializer(serializers.ModelSerializer):
    user = UserBriefSerializer(read_only=True)

    class Meta:
        model = TicketAssignment
        fields = ("user", "label", "assigned_at", "part_done_at")


class AssigneeInputSerializer(serializers.Serializer):
    user = serializers.PrimaryKeyRelatedField(queryset=User.objects.filter(role=Role.DEVELOPER, is_active=True))
    label = serializers.CharField(max_length=40, allow_blank=True, required=False, default="")


def to_entries(items):
    """[{user, label}] from validated input -> [(user, label)] for the service layer."""
    return [(i["user"], i.get("label", "")) for i in items]


class TicketSerializer(serializers.ModelSerializer):
    key = serializers.CharField(read_only=True)
    project = ProjectBriefSerializer(read_only=True)
    reporter = UserBriefSerializer(read_only=True)
    assignees = AssigneeSerializer(source="assignments", many=True, read_only=True)
    is_closed = serializers.SerializerMethodField()
    allowed_moves = serializers.SerializerMethodField()
    pending_approval = serializers.SerializerMethodField()
    attachment_count = serializers.SerializerMethodField()

    class Meta:
        model = Ticket
        fields = (
            "id", "key", "number", "project", *EDITABLE_FIELDS, "status", "is_closed", "reporter", "assignees",
            "created_at", "updated_at", "first_assigned_at", "assigned_at", "first_started_at",
            "ready_for_qa_at", "verified_at", "closed_at", "reopen_count",
            "allowed_moves", "pending_approval", "attachment_count",
        )

    def get_is_closed(self, ticket) -> bool:
        return ticket.status in CLOSED_STATUSES

    def get_allowed_moves(self, ticket) -> list[str]:
        request = self.context.get("request")
        if request is None or ticket.project.is_archived:
            return []
        return workflow.allowed_moves(ticket, request.user)

    def get_pending_approval(self, ticket):
        pending = next((a for a in ticket.approvals.all() if a.state == ApprovalRequest.State.PENDING), None)
        return ApprovalSerializer(pending, context=self.context).data if pending else None

    def get_attachment_count(self, ticket) -> int:
        return len(ticket.attachments.all())


class TicketWriteSerializer(serializers.ModelSerializer):
    """Fields QA can set. `project` and `assignees` only apply on create; later moves use the assign action."""

    project = serializers.PrimaryKeyRelatedField(queryset=Project.objects.all(), required=False)
    assignees = AssigneeInputSerializer(many=True, required=False)

    class Meta:
        model = Ticket
        fields = ("project", "assignees", *EDITABLE_FIELDS)
        extra_kwargs = {
            "priority": {"required": True},
            "severity": {"required": True},
            "title": {"max_length": 200},
        }

    def validate_title(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Give the bug a short title.")
        return value

    def validate(self, attrs):
        if self.instance is None and "project" not in attrs:
            raise serializers.ValidationError({"project": "Choose a project."})
        if self.instance is not None:
            attrs.pop("project", None)
            attrs.pop("assignees", None)
        return attrs


class AssignSerializer(serializers.Serializer):
    assignees = AssigneeInputSerializer(many=True)


class ReleaseSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500, allow_blank=True, required=False, default="")
    user = serializers.PrimaryKeyRelatedField(queryset=User.objects.filter(role=Role.DEVELOPER), required=False, allow_null=True)


class ActivitySerializer(serializers.ModelSerializer):
    actor = UserBriefSerializer(read_only=True)

    class Meta:
        model = TicketActivity
        fields = ("id", "kind", "actor", "data", "created_at")


class StatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=Ticket.Status.choices)
    reason = serializers.CharField(max_length=1000, allow_blank=True, required=False, default="")


class ApprovalRequestSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=ApprovalRequest.Kind.choices)
    reason = serializers.CharField(max_length=1000, allow_blank=True, required=False, default="")
    duplicate_of = serializers.PrimaryKeyRelatedField(queryset=Ticket.objects.all(), required=False, allow_null=True)


class DecisionSerializer(serializers.Serializer):
    approve = serializers.BooleanField()
    note = serializers.CharField(max_length=1000, allow_blank=True, required=False, default="")


class CommentSerializer(serializers.ModelSerializer):
    author = UserBriefSerializer(read_only=True)
    attachments = AttachmentSerializer(many=True, read_only=True)

    class Meta:
        model = Comment
        fields = ("id", "author", "body", "attachments", "created_at")
