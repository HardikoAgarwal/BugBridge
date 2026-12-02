"""Ticket metrics. Each timing is anchored to the event that finishes it, so a ticket closed this week
counts this week even if it was reported last month.

  pickup      = assigned_at   - created_at              how long a bug waited for an owner
  to_ready    = part ready    - assigned_at              how long the owner took to hand their part to QA
  end_to_end  = closed_at         - created_at           report to closed
  reopen rate = tickets reopened at least once / tickets that reached ready-for-QA

All durations count working time only (see `work_time`). Every developer on a ticket is credited with it: their pick-up and ready times come from their own assignment,
while end-to-end time and reopens belong to the ticket. A ticket reopened after they marked their part ready counts against all its assignees.
"""

from collections import defaultdict
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.conf import settings
from django.utils import timezone

from apps.preferences import models as preferences
from apps.tickets.models import CLOSED_STATUSES, Ticket

HOURS = 3600


def since_for(days: int | None):
    return timezone.now() - timedelta(days=days) if days else None


def working_hours() -> dict:
    """The working window durations are measured in; also sent to the UI so it can say so."""
    return {"start": settings.WORK_START_HOUR, "end": settings.WORK_END_HOUR, "days": list(settings.WORK_DAYS), "timezone": settings.WORK_TIMEZONE}


def work_time(start, end) -> timedelta:
    """Time between two moments that falls inside working hours (e.g. 10:00-19:00 Monday to Friday, in the work timezone).
    Evenings, nights and weekends do not count, so a bug picked up at 18:00 and handed over at 11:00 the next day took 2 hours."""
    if start is None or end is None or end <= start:
        return timedelta(0)
    tz = ZoneInfo(settings.WORK_TIMEZONE)
    s, e = start.astimezone(tz), end.astimezone(tz)
    total = timedelta(0)
    day = s.date()
    while day <= e.date():
        if day.weekday() in settings.WORK_DAYS:
            midnight = datetime.combine(day, time(0), tz)
            lo = max(s, midnight + timedelta(hours=settings.WORK_START_HOUR))
            hi = min(e, midnight + timedelta(hours=settings.WORK_END_HOUR))
            if hi > lo:
                total += hi - lo
        day += timedelta(days=1)
    return total


def _avg_hours(deltas):
    deltas = [d.total_seconds() / HOURS for d in deltas if d is not None and d.total_seconds() >= 0]
    return round(sum(deltas) / len(deltas), 1) if deltas else None


def _in(value, since, until=None):
    return value is not None and (since is None or value >= since) and (until is None or value < until)


def previous_window(days: int | None):
    """(start, end) of the period just before the current one, for "vs last period" comparisons. None for all-time."""
    if not days:
        return None
    end = timezone.now() - timedelta(days=days)
    return end - timedelta(days=days), end


class Row:
    """One ticket as seen by one subject. For a developer it carries their own assignment timings;
    for a project or the whole team it carries the ticket's own."""

    __slots__ = ("ticket", "assigned_at", "ready_at", "working")

    def __init__(self, ticket, assigned_at, ready_at, working=False):
        self.ticket, self.assigned_at, self.ready_at = ticket, assigned_at, ready_at
        # Is this subject being waited on right now? (An open, started-or-not bug that has not been handed to QA.)
        self.working = working


# Statuses where the developer is the one holding things up. Needs-info is waiting on QA, so it is not counted against them.
ACTIVE_STATUSES = (Ticket.Status.OPEN, Ticket.Status.IN_PROGRESS, Ticket.Status.REOPENED)


def team_rows(tickets):
    return [Row(t, t.first_assigned_at, t.ready_for_qa_at, t.status in ACTIVE_STATUSES) for t in tickets]


def developer_rows(assignments):
    rows = []
    for a in assignments:
        ready = a.part_done_at
        if ready is None and a.ticket.reopen_count > 0:
            # A reopen clears everyone's "part ready" mark, but they did hand it over once: keep that on their record.
            ready = a.ticket.ready_for_qa_at
        rows.append(Row(a.ticket, a.assigned_at, ready, a.ticket.status in ACTIVE_STATUSES and a.part_done_at is None))
    return rows


def targets() -> dict:
    """Per-priority targets from the Settings page (hours, working time)."""
    prefs = preferences.current()
    return {"pickup": prefs["pickup"], "ready": prefs["ready"]}


def _hrs(delta: timedelta) -> float:
    return delta.total_seconds() / HOURS


def ready_target(ticket) -> float:
    return preferences.current()["ready"].get(ticket.priority, 36)


def pickup_target(ticket) -> float:
    return preferences.current()["pickup"].get(ticket.priority, 9)


def overdue_items(rows, now=None) -> list[dict]:
    """Bugs a developer is holding right now that have taken longer (in working hours) than their priority's target, worst first.
    The clock runs from when they were assigned, or from the last update for a reopened bug (it restarts when QA sends it back)."""
    now = now or timezone.now()
    items = []
    for r in rows:
        t = r.ticket
        if not r.working or r.assigned_at is None:
            continue
        start = t.updated_at if t.status == Ticket.Status.REOPENED else r.assigned_at
        spent, target = _hrs(work_time(start, now)), ready_target(t)
        if spent > target:
            items.append({
                "id": t.id, "key": t.key, "title": t.title, "priority": t.priority, "status": t.status, "project": t.project.name,
                "hours_open": round(spent, 1), "target_hours": target, "over_by_hours": round(spent - target, 1),
            })
    return sorted(items, key=lambda i: -i["over_by_hours"])


def summarise(rows, since, until=None):
    """Metrics for a list of Rows (one developer, one project, or everything). `until` closes the window for the previous-period comparison."""
    rows = list(rows)
    picked = [r for r in rows if _in(r.assigned_at, since, until)]
    ready = [r for r in rows if _in(r.ready_at, since, until)]
    closed = [r for r in rows if _in(r.ticket.closed_at, since, until)]
    finished = [r for r in closed if r.ticket.status == Ticket.Status.CLOSED]
    reopened = [r for r in ready if r.ticket.reopen_count > 0]
    open_now = [r for r in rows if r.ticket.status not in CLOSED_STATUSES]
    # On time = handed to QA within the target for the bug's priority. Delay = how far past the target the late ones ran.
    spent = [(_hrs(work_time(r.assigned_at, r.ready_at)), ready_target(r.ticket)) for r in ready if r.assigned_at]
    late = [s - t for s, t in spent if s > t]
    return {
        "reported": len([r for r in rows if _in(r.ticket.created_at, since, until)]),
        "assigned": len(picked),
        "sent_to_qa": len(ready),
        "closed": len(finished),
        "wont_fix_or_duplicate": len(closed) - len(finished),
        "open_now": len(open_now),
        "unassigned_now": len([r for r in open_now if not r.ticket.assignments.all()]),
        "in_progress_now": len([r for r in open_now if r.ticket.status == Ticket.Status.IN_PROGRESS]),
        "avg_pickup_hours": _avg_hours(work_time(r.ticket.created_at, r.assigned_at) for r in picked),
        "avg_to_ready_hours": _avg_hours(work_time(r.assigned_at, r.ready_at) for r in ready if r.assigned_at),
        "avg_end_to_end_hours": _avg_hours(work_time(r.ticket.created_at, r.ticket.closed_at) for r in finished),
        "reopened": len(reopened),
        "reopen_rate": round(len(reopened) / len(ready), 3) if ready else None,
        "on_time_rate": round((len(spent) - len(late)) / len(spent), 3) if spent else None,
        "late_count": len(late),
        "avg_delay_hours": round(sum(late) / len(late), 1) if late else (0.0 if spent else None),
        "avg_ready_target_hours": round(sum(t for _, t in spent) / len(spent), 1) if spent else None,
        "avg_pickup_target_hours": round(sum(pickup_target(r.ticket) for r in picked) / len(picked), 1) if picked else None,
        "overdue_now": len(overdue_items(rows)),
    }


def trend(tickets, days: int):
    """Reported vs closed per day for the last `days` days (capped at 90 so the chart stays readable)."""
    days = min(days or 30, 90)
    today = timezone.localdate()
    buckets = {today - timedelta(days=i): {"reported": 0, "closed": 0} for i in range(days - 1, -1, -1)}
    for t in tickets:
        created = timezone.localtime(t.created_at).date()
        if created in buckets:
            buckets[created]["reported"] += 1
        if t.closed_at:
            closed = timezone.localtime(t.closed_at).date()
            if closed in buckets:
                buckets[closed]["closed"] += 1
    return [{"date": d.isoformat(), **v} for d, v in buckets.items()]


def handoff_trend(rows, days: int):
    """Per day: developers picking work up, and parts handed to QA. Feeds the developer tab's small charts."""
    days = min(days or 30, 90)
    today = timezone.localdate()
    buckets = {today - timedelta(days=i): {"picked_up": 0, "handed_to_qa": 0} for i in range(days - 1, -1, -1)}
    for r in rows:
        for stamp, key in ((r.assigned_at, "picked_up"), (r.ready_at, "handed_to_qa")):
            if stamp:
                d = timezone.localtime(stamp).date()
                if d in buckets:
                    buckets[d][key] += 1
    return [{"date": d.isoformat(), **v} for d, v in buckets.items()]


def breakdown(tickets, attr, choices):
    counts = defaultdict(int)
    for t in tickets:
        if t.status not in CLOSED_STATUSES:
            counts[getattr(t, attr)] += 1
    return [{"key": value, "label": label, "count": counts.get(value, 0)} for value, label in choices]
