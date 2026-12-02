"""Slack reminders: one when a bug passes its target, one when a bug sits without an owner. Each goes out once per round."""

import logging

from django.utils import timezone

from apps.analytics import metrics
from apps.preferences import models as preferences
from apps.tickets.models import Ticket, TicketAssignment

from .tasks import notify

logger = logging.getLogger(__name__)


def _claim(ticket_id: int, field: str, now) -> bool:
    """Mark a reminder as sent; False if another run already did (so a bug is reminded about only once)."""
    return bool(Ticket.objects.filter(pk=ticket_id, **{f"{field}__isnull": True}).update(**{field: now}))


def run(now=None) -> dict:
    now = now or timezone.now()
    prefs = preferences.current()
    sent = {"overdue": 0, "unassigned": 0}

    if prefs["remind_overdue"]:
        assignments = (
            TicketAssignment.objects.filter(ticket__status__in=metrics.ACTIVE_STATUSES, ticket__overdue_reminded_at__isnull=True, ticket__project__is_archived=False)
            .select_related("ticket", "ticket__project").prefetch_related("ticket__assignments")
        )
        seen = set()
        for item in metrics.overdue_items(metrics.developer_rows(list(assignments)), now):
            if item["id"] in seen:  # a bug with two owners is reminded about once
                continue
            seen.add(item["id"])
            if _claim(item["id"], "overdue_reminded_at", now):
                notify(Ticket.objects.select_related("project").get(pk=item["id"]), "overdue", hours_open=item["hours_open"], target_hours=item["target_hours"])
                sent["overdue"] += 1

    if prefs["remind_unassigned"]:
        waiting = Ticket.objects.filter(status=Ticket.Status.OPEN, assignments__isnull=True, unassigned_reminded_at__isnull=True, project__is_archived=False).select_related("project")
        for ticket in waiting:
            hours = metrics._hrs(metrics.work_time(ticket.created_at, now))
            if hours >= prefs["unassigned_after_hours"] and _claim(ticket.id, "unassigned_reminded_at", now):
                notify(ticket, "unassigned_reminder", hours=round(hours, 1))
                sent["unassigned"] += 1

    if any(sent.values()):
        logger.info("Reminders sent: %s", sent)
    return sent
