import re

import django_filters as filters
from django_filters.rest_framework import DjangoFilterBackend
from django.db.models import Exists, OuterRef, Q
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.accounts.models import Role
from common.permissions import IsDeveloper, IsQA

from . import services
from .models import CLOSED_STATUSES, ApprovalRequest, Ticket, TicketAssignment
from .serializers import (
    ActivitySerializer, ApprovalRequestSerializer, ApprovalSerializer, AssignSerializer, AttachmentSerializer, CommentSerializer,
    DecisionSerializer, ReleaseSerializer, to_entries, StatusSerializer, TicketSerializer, TicketWriteSerializer,
)


class TicketSearch(SearchFilter):
    """Free-text search on title and description; typing a bug's key (WEB-12) finds that bug."""

    key_pattern = re.compile(r"^\s*([A-Za-z][A-Za-z0-9]{1,5})-(\d+)\s*$")

    def filter_queryset(self, request, queryset, view):
        match = self.key_pattern.match(request.query_params.get(self.search_param, ""))
        if match:
            return queryset.filter(project__key__iexact=match.group(1), number=int(match.group(2)))
        return super().filter_queryset(request, queryset, view)


class CsvFilter(filters.BaseInFilter, filters.CharFilter):
    pass


class TicketFilter(filters.FilterSet):
    status = CsvFilter(field_name="status", lookup_expr="in")
    priority = CsvFilter(field_name="priority", lookup_expr="in")
    severity = CsvFilter(field_name="severity", lookup_expr="in")
    project = filters.NumberFilter(field_name="project_id")
    reporter = filters.NumberFilter(field_name="reporter_id")
    # "me", "unassigned", or a user id.
    assignee = filters.CharFilter(method="filter_assignee")
    open = filters.BooleanFilter(method="filter_open")
    pending_approval = filters.BooleanFilter(method="filter_pending_approval")
    # QA's inbox: bugs waiting on QA to review, or with a developer's question / request waiting for an answer.
    needs_attention = filters.BooleanFilter(method="filter_needs_attention")

    class Meta:
        model = Ticket
        fields = []

    def filter_assignee(self, qs, name, value):
        if value == "me":
            return qs.filter(assignments__user=self.request.user)
        if value == "unassigned":
            return qs.filter(assignments__isnull=True)
        return qs.filter(assignments__user_id=value) if value.isdigit() else qs.none()

    def filter_open(self, qs, name, value):
        closed = Q(status__in=CLOSED_STATUSES)
        return qs.exclude(closed) if value else qs.filter(closed)


def _attention_filter(self, qs, name, value):
    pending = Exists(ApprovalRequest.objects.filter(ticket=OuterRef("pk"), state=ApprovalRequest.State.PENDING))
    waiting = Q(status=Ticket.Status.READY_FOR_QA) | Q(pending)
    return qs.filter(waiting) if value else qs.exclude(waiting)


def _pending_filter(self, qs, name, value):
    pending = Exists(ApprovalRequest.objects.filter(ticket=OuterRef("pk"), state=ApprovalRequest.State.PENDING))
    return qs.filter(pending) if value else qs.filter(~pending)


TicketFilter.filter_pending_approval = _pending_filter
TicketFilter.filter_needs_attention = _attention_filter


def _base():
    return Ticket.objects.select_related("project", "reporter").prefetch_related("approvals", "attachments", "assignments__user")


def project_tickets(user):
    """Every ticket in the projects a developer belongs to (QA sees all). Only used to answer a pick-up, so a developer who just lost the race gets a
    clear "already has an assignee" instead of "not found"."""
    qs = _base()
    return qs.filter(project__memberships__user=user) if user.role == Role.DEVELOPER else qs


def visible_tickets(user):
    """What a person may see. QA sees everything. A developer sees only bugs in their projects that are assigned to them or that nobody has taken yet;
    bugs assigned to someone else are not theirs to see."""
    qs = project_tickets(user)
    if user.role == Role.DEVELOPER:
        mine = Exists(TicketAssignment.objects.filter(ticket=OuterRef("pk"), user=user))
        taken = Exists(TicketAssignment.objects.filter(ticket=OuterRef("pk")))
        qs = qs.filter(Q(mine) | ~Q(taken))
    return qs


class TicketViewSet(mixins.CreateModelMixin, mixins.RetrieveModelMixin, mixins.UpdateModelMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    """QA sees every ticket. A developer sees the ones assigned to them and the unassigned ones in their projects. Only QA creates and edits."""

    filterset_class = TicketFilter
    filter_backends = (DjangoFilterBackend, TicketSearch, OrderingFilter)
    parser_classes = (JSONParser, MultiPartParser, FormParser)
    search_fields = ("title", "description")
    ordering_fields = ("created_at", "updated_at")
    ordering = ("-created_at",)
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        if self.action == "pick_up":
            return project_tickets(self.request.user)
        return visible_tickets(self.request.user)

    def get_serializer_class(self):
        return TicketWriteSerializer if self.action in ("create", "partial_update") else TicketSerializer

    def get_permissions(self):
        if self.action in ("list", "retrieve", "activity", "timeline", "comments", "attachments", "remove_attachment", "status", "approvals"):
            return super().get_permissions()
        if self.action == "pick_up":
            return [IsDeveloper()]
        if self.action == "decide":
            return [IsQA()]
        return [IsQA()]

    def get_throttles(self):
        if self.action == "create":
            from rest_framework.throttling import ScopedRateThrottle

            self.throttle_scope = "ticket_create"
            return [ScopedRateThrottle()]
        return super().get_throttles()

    def _out(self, ticket, code=status.HTTP_200_OK):
        ticket = visible_tickets(self.request.user).get(pk=ticket.pk)
        return Response(TicketSerializer(ticket, context=self.get_serializer_context()).data, status=code)

    def create(self, request, *args, **kwargs):
        body = TicketWriteSerializer(data=request.data, context=self.get_serializer_context())
        body.is_valid(raise_exception=True)
        data = dict(body.validated_data)
        entries = to_entries(data.pop("assignees", []))
        ticket = services.create_ticket(reporter=request.user, assignees=entries, **data)
        return self._out(ticket, status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        ticket = self.get_object()
        body = TicketWriteSerializer(ticket, data=request.data, partial=True, context=self.get_serializer_context())
        body.is_valid(raise_exception=True)
        return self._out(services.update_ticket(ticket.pk, actor=request.user, **body.validated_data))

    @action(detail=True, methods=["post"])
    def assign(self, request, pk=None):
        """QA sets everyone on the ticket: `{"assignees": [{"user": 3, "label": "Backend"}]}`. An empty list returns it to the pool."""
        ticket = self.get_object()
        body = AssignSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        services.assign(ticket.pk, assignees=to_entries(body.validated_data["assignees"]), actor=request.user)
        return self._out(ticket)

    @action(detail=True, methods=["post"], url_path="pick-up")
    def pick_up(self, request, pk=None):
        ticket = self.get_object()
        services.pick_up(ticket.pk, user=request.user)
        return self._out(ticket)

    @action(detail=True, methods=["post"])
    def release(self, request, pk=None):
        ticket = self.get_object()
        body = ReleaseSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        services.release(ticket.pk, actor=request.user, reason=body.validated_data["reason"], user=body.validated_data.get("user"))
        return self._out(ticket)

    @action(detail=True, methods=["get"])
    def activity(self, request, pk=None):
        ticket = self.get_object()
        return Response(ActivitySerializer(ticket.activity.select_related("actor"), many=True).data)

    @action(detail=True, methods=["get"])
    def timeline(self, request, pk=None):
        """Comments and activity merged, oldest first: the whole conversation about this ticket."""
        ticket = self.get_object()
        ctx = self.get_serializer_context()
        items = [{"type": "activity", **row} for row in ActivitySerializer(ticket.activity.select_related("actor"), many=True).data]
        comments = ticket.comments.select_related("author").prefetch_related("attachments")
        items += [{"type": "comment", **row} for row in CommentSerializer(comments, many=True, context=ctx).data]
        items.sort(key=lambda i: (i["created_at"], i["type"], i["id"]))
        return Response(items)

    @action(detail=True, methods=["post"])
    def status(self, request, pk=None):
        ticket = self.get_object()
        body = StatusSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        services.change_status(ticket.pk, to=body.validated_data["status"], actor=request.user, reason=body.validated_data["reason"])
        return self._out(ticket)

    @action(detail=True, methods=["get", "post"])
    def approvals(self, request, pk=None):
        ticket = self.get_object()
        if request.method == "GET":
            return Response(ApprovalSerializer(ticket.approvals.select_related("requested_by", "decided_by", "duplicate_of"), many=True).data)
        body = ApprovalRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        data = body.validated_data
        dup = data.get("duplicate_of")
        if dup is not None and not visible_tickets(request.user).filter(pk=dup.pk).exists():
            dup = None  # can't reference a ticket they can't see; the service then reports it as invalid
        approval = services.request_approval(ticket.pk, actor=request.user, kind=data["kind"], reason=data["reason"], duplicate_of=dup)
        return Response(ApprovalSerializer(approval).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path=r"approvals/(?P<approval_id>\d+)/decide")
    def decide(self, request, pk=None, approval_id=None):
        ticket = self.get_object()
        body = DecisionSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        services.decide_approval(ticket.pk, int(approval_id), actor=request.user, approve=body.validated_data["approve"], note=body.validated_data["note"])
        return self._out(ticket)

    @action(detail=True, methods=["post"])
    def comments(self, request, pk=None):
        ticket = self.get_object()
        comment = services.add_comment(ticket.pk, author=request.user, body=request.data.get("body", ""), files=request.FILES.getlist("files"))
        comment = ticket.comments.prefetch_related("attachments").select_related("author").get(pk=comment.pk)
        return Response(CommentSerializer(comment, context=self.get_serializer_context()).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["get", "post"])
    def attachments(self, request, pk=None):
        ticket = self.get_object()
        if request.method == "GET":
            rows = ticket.attachments.select_related("uploaded_by")
            return Response(AttachmentSerializer(rows, many=True, context=self.get_serializer_context()).data)
        saved = services.add_attachments(ticket.pk, user=request.user, files=request.FILES.getlist("files"))
        return Response(AttachmentSerializer(saved, many=True, context=self.get_serializer_context()).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["delete"], url_path=r"attachments/(?P<attachment_id>\d+)")
    def remove_attachment(self, request, pk=None, attachment_id=None):
        ticket = self.get_object()
        services.delete_attachment(ticket.pk, int(attachment_id), actor=request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)
