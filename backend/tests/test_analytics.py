from datetime import timedelta

import pytest
from django.utils import timezone

from apps.tickets.models import Ticket, TicketAssignment

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def round_the_clock(settings):
    """These tests set up timings in plain elapsed hours; working-hours maths has its own tests in test_work_hours.py."""
    settings.WORK_START_HOUR, settings.WORK_END_HOUR, settings.WORK_DAYS = 0, 24, (0, 1, 2, 3, 4, 5, 6)


def hours(n):
    return timedelta(hours=n)


def timeline(ticket, *, assigned=None, ready=None, closed=None, reopen=0, status=None):
    """Backdate a ticket's milestones relative to its creation, for deterministic averages."""
    base = timezone.now() - timedelta(days=5)
    Ticket.objects.filter(pk=ticket.pk).update(
        created_at=base,
        first_assigned_at=base + hours(assigned) if assigned is not None else None,
        ready_for_qa_at=base + hours(ready) if ready is not None else None,
        closed_at=base + hours(closed) if closed is not None else None,
        reopen_count=reopen,
        status=status or ("CLOSED" if closed is not None else "OPEN"),
    )
    TicketAssignment.objects.filter(ticket=ticket).update(
        assigned_at=base + hours(assigned) if assigned is not None else base,
        part_done_at=base + hours(ready) if ready is not None else None,
    )


@pytest.fixture
def data(qa, dev, dev2, team, make_ticket):
    a = make_ticket(team, qa, assignee=dev)       # picked up after 2h, ready after 10h total, closed at 24h
    timeline(a, assigned=2, ready=10, closed=24)
    b = make_ticket(team, qa, assignee=dev)       # picked up after 4h, ready at 8h, reopened once, closed at 48h
    timeline(b, assigned=4, ready=8, closed=48, reopen=1)
    c = make_ticket(team, qa, assignee=dev2)      # still open, picked up after 1h
    timeline(c, assigned=1, status="IN_PROGRESS")
    make_ticket(team, qa)                         # unassigned
    return team


def dev_row(res, user):
    return next(r for r in res.data["developers"] if r["developer"]["id"] == user.id)


def test_developer_metrics(client_for, qa, dev, dev2, data):
    res = client_for(qa).get("/api/v1/analytics/developers/")
    row = dev_row(res, dev)
    assert row["assigned"] == 2 and row["closed"] == 2 and row["open_now"] == 0
    assert row["avg_pickup_hours"] == 3.0            # (2 + 4) / 2
    assert row["avg_to_ready_hours"] == 6.0          # (8 + 4) / 2
    assert row["avg_end_to_end_hours"] == 36.0       # (24 + 48) / 2
    assert row["reopened"] == 1 and row["reopen_rate"] == 0.5
    other = dev_row(res, dev2)
    assert other["open_now"] == 1 and other["in_progress_now"] == 1 and other["avg_to_ready_hours"] is None and other["reopen_rate"] is None


def test_multi_assignee_credit_uses_each_persons_own_times(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa, assignees=[dev, dev2])
    timeline(t, assigned=1, ready=10, closed=20)
    TicketAssignment.objects.filter(ticket=t, user=dev).update(part_done_at=t.created_at + hours(3))
    TicketAssignment.objects.filter(ticket=t, user=dev2).update(part_done_at=t.created_at + hours(9))
    Ticket.objects.filter(pk=t.pk).update(created_at=timezone.now() - timedelta(days=5))
    res = client_for(qa).get("/api/v1/analytics/developers/")
    assert dev_row(res, dev)["sent_to_qa"] == 1 and dev_row(res, dev2)["sent_to_qa"] == 1
    assert dev_row(res, dev)["closed"] == 1 and dev_row(res, dev2)["closed"] == 1  # both credited with the close


def test_period_filter_excludes_old_events(client_for, qa, dev, data):
    res = client_for(qa).get("/api/v1/analytics/developers/?days=1")
    assert dev_row(res, dev)["closed"] == 0 and dev_row(res, dev)["avg_end_to_end_hours"] is None
    assert dev_row(client_for(qa).get("/api/v1/analytics/developers/?days=0"), dev)["closed"] == 2


def test_overview(client_for, qa, data):
    res = client_for(qa).get("/api/v1/analytics/overview/")
    s = res.data["summary"]
    assert s["reported"] == 4 and s["closed"] == 2 and s["open_now"] == 2 and s["unassigned_now"] == 1
    assert len(res.data["trend"]) == 30
    assert sum(d["reported"] for d in res.data["trend"]) == 4 and sum(d["closed"] for d in res.data["trend"]) == 2
    assert {x["key"]: x["count"] for x in res.data["by_status"]}["IN_PROGRESS"] == 1
    assert res.data["awaiting_qa"] == 0


def test_projects_breakdown(client_for, qa, data):
    from apps.projects.models import Project

    Project.objects.create(name="Empty", key="EMP")
    rows = {r["project"]["key"]: r for r in client_for(qa).get("/api/v1/analytics/projects/").data["projects"]}
    assert rows["WEB"]["open_now"] == 2 and rows["WEB"]["closed"] == 2
    assert rows["EMP"]["reported"] == 0 and rows["EMP"]["avg_end_to_end_hours"] is None


def test_project_filter(client_for, qa, data):
    from apps.projects.models import Project

    other = Project.objects.create(name="Other", key="OTH")
    assert client_for(qa).get(f"/api/v1/analytics/overview/?project={other.id}").data["summary"]["reported"] == 0
    assert client_for(qa).get(f"/api/v1/analytics/overview/?project={data.id}").data["summary"]["reported"] == 4


def test_developer_self_view_only_shows_own_numbers(client_for, dev, dev2, data):
    res = client_for(dev).get("/api/v1/analytics/me/")
    assert res.status_code == 200
    assert res.data["summary"]["closed"] == 2 and res.data["summary"]["avg_pickup_hours"] == 3.0
    assert res.data["available_to_pick_up"] == 1
    assert client_for(dev2).get("/api/v1/analytics/me/").data["summary"]["closed"] == 0


def test_permissions(client_for, qa, dev, data):
    for url in ("overview", "developers", "projects"):
        assert client_for(dev).get(f"/api/v1/analytics/{url}/").status_code == 403
    assert client_for(qa).get("/api/v1/analytics/me/").status_code == 403
    assert client_for().get("/api/v1/analytics/overview/").status_code == 401


@pytest.mark.parametrize("qs", ["days=abc", "days=-1", "days=999", "project=x"])
def test_bad_params_are_400(client_for, qa, qs):
    assert client_for(qa).get(f"/api/v1/analytics/overview/?{qs}").status_code == 400


def test_currently_reopened_ticket_still_counts_against_reopen_rate(client_for, qa, dev, team, make_ticket):
    from rest_framework.test import APIClient  # noqa: F401

    t = make_ticket(team, qa, assignee=dev)
    timeline(t, assigned=1, ready=6, reopen=1, status="REOPENED")
    TicketAssignment.objects.filter(ticket=t).update(part_done_at=None)  # what a reopen does
    row = dev_row(client_for(qa).get("/api/v1/analytics/developers/"), dev)
    assert row["sent_to_qa"] == 1 and row["reopened"] == 1 and row["reopen_rate"] == 1.0


def test_previous_period_summary_for_comparison(client_for, qa, dev, team, make_ticket):
    now = timezone.now()
    recent = make_ticket(team, qa, assignee=dev)
    Ticket.objects.filter(pk=recent.pk).update(created_at=now - timedelta(days=5), status="CLOSED", closed_at=now - timedelta(days=4))
    older = make_ticket(team, qa, assignee=dev)
    Ticket.objects.filter(pk=older.pk).update(created_at=now - timedelta(days=40), status="CLOSED", closed_at=now - timedelta(days=38))
    res = client_for(qa).get("/api/v1/analytics/overview/?days=30").data
    assert res["summary"]["closed"] == 1 and res["previous"]["closed"] == 1 and res["previous"]["reported"] == 1
    assert client_for(qa).get("/api/v1/analytics/overview/?days=0").data["previous"] is None  # all time has nothing to compare with


def test_developers_tab_has_team_summary_previous_and_trend(client_for, qa, dev, dev2, data):
    res = client_for(qa).get("/api/v1/analytics/developers/").data
    assert res["summary"]["active_developers"] == 2
    assert res["summary"]["sent_to_qa"] == 2 and res["previous"] is not None
    assert len(res["trend"]) == 30 and sum(d["handed_to_qa"] for d in res["trend"]) == 2


def test_developer_self_view_includes_previous(client_for, dev, data):
    assert "previous" in client_for(dev).get("/api/v1/analytics/me/").data
