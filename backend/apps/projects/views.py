from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Q
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.accounts.models import Role
from apps.realtime import broadcast
from apps.realtime.groups import QA_GROUP, project_group, user_group
from apps.tickets.models import CLOSED_STATUSES, Ticket
from common.exceptions import DomainError
from common.permissions import IsQA

from .models import Project, ProjectMember
from .serializers import AddMemberSerializer, ProjectSerializer

User = get_user_model()


def visible_projects(user):
    qs = Project.objects.all()
    if user.role == Role.DEVELOPER:
        qs = qs.filter(memberships__user=user)
    return qs


class ProjectViewSet(mixins.CreateModelMixin, mixins.RetrieveModelMixin, mixins.UpdateModelMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    """Projects are archived, never deleted, so ticket history and analytics stay intact."""

    serializer_class = ProjectSerializer
    search_fields = ("name", "key")
    filterset_fields = ("is_archived",)
    ordering_fields = ("name", "created_at")

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return super().get_permissions()
        return [IsQA()]

    def get_queryset(self):
        open_q = Q(tickets__status__in=[s for s in Ticket.Status.values if s not in CLOSED_STATUSES])
        return (
            visible_projects(self.request.user)
            .distinct()
            .order_by("name")
            .prefetch_related("memberships__user")
            .annotate(
                open_ticket_count=Count("tickets", filter=open_q, distinct=True),
                unassigned_ticket_count=Count("tickets", filter=open_q & Q(tickets__assignments__isnull=True), distinct=True),
            )
        )

    def perform_create(self, serializer):
        serializer.save()
        broadcast.publish([QA_GROUP], {"event": "project.changed", "project": serializer.instance.id})

    def perform_update(self, serializer):
        serializer.save()
        self._announce(serializer.instance)

    def _announce(self, project):
        broadcast.publish([QA_GROUP, project_group(project.id)], {"event": "project.changed", "project": project.id})

    @action(detail=True, methods=["post"])
    def archive(self, request, pk=None):
        return self._set_archived(True)

    @action(detail=True, methods=["post"])
    def unarchive(self, request, pk=None):
        return self._set_archived(False)

    def _set_archived(self, archived: bool):
        project = self.get_object()
        project.is_archived = archived
        project.save(update_fields=["is_archived"])
        self._announce(project)
        return Response(self.get_serializer(self.get_queryset().get(pk=project.pk)).data)

    @action(detail=True, methods=["post"], url_path="members")
    def add_member(self, request, pk=None):
        project = self.get_object()
        body = AddMemberSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        user = User.objects.filter(pk=body.validated_data["user_id"], is_active=True).first()
        if user is None:
            raise DomainError("That user doesn't exist.", code="not_found", status_code=status.HTTP_404_NOT_FOUND)
        if user.role != Role.DEVELOPER:
            raise DomainError("Only developers are added to projects; QA admins already see every project.", code="invalid_member", status_code=400)
        ProjectMember.objects.get_or_create(project=project, user=user)
        broadcast.publish([QA_GROUP, project_group(project.id), user_group(user.id)], {"event": "project.changed", "project": project.id})
        return Response(self.get_serializer(self.get_queryset().get(pk=project.pk)).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["delete"], url_path=r"members/(?P<user_id>\d+)")
    def remove_member(self, request, pk=None, user_id=None):
        project = self.get_object()
        from apps.tickets import services

        with transaction.atomic():
            # Open tickets they were holding go back to the pool rather than staying with someone who can no longer see them.
            services.release_all_for_member(project, int(user_id), actor=request.user)
            ProjectMember.objects.filter(project=project, user_id=user_id).delete()
        broadcast.publish([QA_GROUP, project_group(project.id), user_group(int(user_id))], {"event": "project.changed", "project": project.id})
        return Response(self.get_serializer(self.get_queryset().get(pk=project.pk)).data)

    @action(detail=True, methods=["post"], url_path="slack-test")
    def slack_test(self, request, pk=None):
        """Send a test message to the project's Slack channel so QA can confirm the ID and bot access."""
        from apps.notifications.tasks import send_test

        return Response(send_test(self.get_object(), request.user))
