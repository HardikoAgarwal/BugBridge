from django.contrib.auth import get_user_model
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Role
from apps.projects.models import Project
from apps.tickets.models import CLOSED_STATUSES, Ticket, TicketAssignment
from common.exceptions import DomainError
from common.permissions import IsDeveloper, IsQA

from . import metrics

User = get_user_model()


def _params(request):
    try:
        days = int(request.query_params.get("days", 30))
    except ValueError:
        raise DomainError("`days` must be a number.", code="invalid_days", status_code=400)
    if days < 0 or days > 365:
        raise DomainError("`days` must be between 0 (all time) and 365.", code="invalid_days", status_code=400)
    project = request.query_params.get("project")
    if project is not None and not project.isdigit():
        raise DomainError("`project` must be an id.", code="invalid_project", status_code=400)
    return days, int(project) if project else None


def _previous(rows, days):
    window = metrics.previous_window(days)
    return metrics.summarise(rows, *window) if window else None


def _tickets(project_id=None):
    qs = Ticket.objects.select_related("project").prefetch_related("assignments")
    if project_id:
        qs = qs.filter(project_id=project_id)
    return qs


class OverviewView(APIView):
    """QA: the health of the whole team (or one project) at a glance."""

    permission_classes = [IsQA]

    def get(self, request):
        days, project = _params(request)
        tickets = list(_tickets(project))
        since = metrics.since_for(days)
        return Response({
            "days": days,
            "working_hours": metrics.working_hours(),
            "summary": metrics.summarise(metrics.team_rows(tickets), since),
            "previous": _previous(metrics.team_rows(tickets), days),
            "trend": metrics.trend(tickets, days),
            "by_priority": metrics.breakdown(tickets, "priority", Ticket.Priority.choices),
            "by_severity": metrics.breakdown(tickets, "severity", Ticket.Severity.choices),
            "by_status": metrics.breakdown(tickets, "status", Ticket.Status.choices),
            "awaiting_qa": len([t for t in tickets if t.status == Ticket.Status.READY_FOR_QA]),
        })


class DevelopersView(APIView):
    """QA: one row per developer, for comparing how the team is doing and who needs help."""

    permission_classes = [IsQA]

    def get(self, request):
        days, project = _params(request)
        since = metrics.since_for(days)
        assignments = TicketAssignment.objects.select_related("ticket", "ticket__project").prefetch_related("ticket__assignments")
        if project:
            assignments = assignments.filter(ticket__project_id=project)
        by_dev = {}
        for a in assignments:
            by_dev.setdefault(a.user_id, []).append(a)
        devs = User.objects.filter(role=Role.DEVELOPER, is_active=True)
        if project:
            devs = devs.filter(project_memberships__project_id=project)
        devs = list(devs.order_by("full_name"))
        rows = []
        for d in devs:
            dev_rows = metrics.developer_rows(by_dev.get(d.id, []))
            rows.append({"developer": {"id": d.id, "full_name": d.full_name, "email": d.email}, **metrics.summarise(dev_rows, since), "overdue_items": metrics.overdue_items(dev_rows)[:5]})
        everyone = metrics.developer_rows([a for d in devs for a in by_dev.get(d.id, [])])
        return Response({
            "days": days,
            "working_hours": metrics.working_hours(),
            "targets": metrics.targets(),
            "developers": rows,
            "summary": {**metrics.summarise(everyone, since), "active_developers": len([r for r in rows if r["assigned"] or r["open_now"]])},
            "previous": _previous(everyone, days),
            "trend": metrics.handoff_trend(everyone, days),
        })


class ProjectsView(APIView):
    permission_classes = [IsQA]

    def get(self, request):
        days, _ = _params(request)
        since = metrics.since_for(days)
        by_project = {}
        for t in _tickets():
            by_project.setdefault(t.project_id, []).append(t)
        rows = [
            {"project": {"id": p.id, "key": p.key, "name": p.name, "is_archived": p.is_archived}, **metrics.summarise(metrics.team_rows(by_project.get(p.id, [])), since)}
            for p in Project.objects.order_by("name")
        ]
        return Response({"days": days, "working_hours": metrics.working_hours(), "projects": rows})


class MeView(APIView):
    """A developer's own numbers. Never exposes anyone else's."""

    permission_classes = [IsDeveloper]

    def get(self, request):
        days, project = _params(request)
        since = metrics.since_for(days)
        assignments = list(TicketAssignment.objects.filter(user=request.user).select_related("ticket", "ticket__project").prefetch_related("ticket__assignments"))
        if project:
            assignments = [a for a in assignments if a.ticket.project_id == project]
        mine = [a.ticket for a in assignments]
        pool_count = Ticket.objects.filter(project__memberships__user=request.user, assignments__isnull=True).exclude(status__in=CLOSED_STATUSES).count()
        return Response({
            "days": days,
            "working_hours": metrics.working_hours(),
            "targets": metrics.targets(),
            "overdue_items": metrics.overdue_items(metrics.developer_rows(assignments))[:8],
            "summary": metrics.summarise(metrics.developer_rows(assignments), since),
            "previous": _previous(metrics.developer_rows(assignments), days),
            "trend": metrics.trend(mine, days),
            "by_status": metrics.breakdown(mine, "status", Ticket.Status.choices),
            "by_priority": metrics.breakdown(mine, "priority", Ticket.Priority.choices),
            "available_to_pick_up": pool_count,
        })
