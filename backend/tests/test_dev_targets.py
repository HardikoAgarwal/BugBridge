"""Developer analytics against targets: on-time rate, delay, and what is overdue right now (all in working hours)."""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.tickets.models import Ticket, TicketAssignment

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def round_the_clock(settings):
    """Plain elapsed hours keep the arithmetic readable; working-hours maths is covered in test_work_hours.py."""
    settings.WORK_START_HOUR, settings.WORK_END_HOUR, settings.WORK_DAYS = 0, 24, (0, 1, 2, 3, 4, 5, 6)
    settings.TARGET_READY_HOURS = {"CRITICAL": 4, "HIGH": 8, "MEDIUM": 16, "LOW": 32}
    settings.TARGET_PICKUP_HOURS = {"CRITICAL": 1, "HIGH": 2, "MEDIUM": 4, "LOW": 8}


def make(make_ticket, project, qa, dev, priority, *, ago, spent=None, status="IN_PROGRESS", updated_ago=None):
    """A bug assigned `ago` hours back. With `spent`, the developer handed it over `spent` hours after being assigned."""
    t = make_ticket(project, qa, assignee=dev, priority=priority)
    assigned = timezone.now() - timedelta(hours=ago)
    ready = assigned + timedelta(hours=spent) if spent is not None else None
    fields = {"created_at": assigned - timedelta(hours=1), "first_assigned_at": assigned, "ready_for_qa_at": ready, "status": "READY_FOR_QA" if spent is not None else status}
    if updated_ago is not None:
        fields["updated_at"] = timezone.now() - timedelta(hours=updated_ago)
    Ticket.objects.filter(pk=t.pk).update(**fields)
    TicketAssignment.objects.filter(ticket=t).update(assigned_at=assigned, part_done_at=ready)
    return t


def row(client, qa, dev, **q):
    res = client.get("/api/v1/analytics/developers/", q).data
    return next(r for r in res["developers"] if r["developer"]["id"] == dev.id), res


def test_on_time_rate_and_delay_use_the_priority_target(client_for, qa, dev, project, make_ticket):
    make(make_ticket, project, qa, dev, "CRITICAL", ago=50, spent=3)   # target 4h: on time
    make(make_ticket, project, qa, dev, "CRITICAL", ago=50, spent=7)   # 3h late
    make(make_ticket, project, qa, dev, "LOW", ago=50, spent=30)       # target 32h: on time
    make(make_ticket, project, qa, dev, "HIGH", ago=50, spent=14)      # 6h late
    r, _ = row(client_for(qa), qa, dev, days=0)
    assert r["sent_to_qa"] == 4 and r["late_count"] == 2
    assert r["on_time_rate"] == 0.5
    assert r["avg_delay_hours"] == 4.5                  # (3 + 6) / 2
    assert r["avg_ready_target_hours"] == 12.0          # (4 + 4 + 32 + 8) / 4


def test_nothing_late_means_zero_delay_not_missing(client_for, qa, dev, project, make_ticket):
    make(make_ticket, project, qa, dev, "MEDIUM", ago=40, spent=5)
    r, _ = row(client_for(qa), qa, dev, days=0)
    assert r["on_time_rate"] == 1.0 and r["avg_delay_hours"] == 0.0 and r["late_count"] == 0


def test_no_handoffs_means_no_rate(client_for, qa, dev, project, make_ticket):
    r, _ = row(client_for(qa), qa, dev, days=0)
    assert r["on_time_rate"] is None and r["avg_delay_hours"] is None


def test_overdue_now_lists_open_bugs_past_their_target_worst_first(client_for, qa, dev, project, make_ticket):
    ok = make(make_ticket, project, qa, dev, "HIGH", ago=3)           # 3h of 8h target
    worst = make(make_ticket, project, qa, dev, "CRITICAL", ago=30)   # 26h over
    late = make(make_ticket, project, qa, dev, "MEDIUM", ago=20)      # 4h over
    r, res = row(client_for(qa), qa, dev)
    assert r["overdue_now"] == 2
    assert [i["key"] for i in r["overdue_items"]] == [worst.key, late.key]
    assert r["overdue_items"][0]["over_by_hours"] == 26.0 and r["overdue_items"][0]["target_hours"] == 4
    assert ok.key not in [i["key"] for i in r["overdue_items"]]
    assert res["summary"]["overdue_now"] == 2


def test_handed_over_needs_info_and_closed_bugs_are_not_overdue(client_for, qa, dev, project, make_ticket):
    make(make_ticket, project, qa, dev, "CRITICAL", ago=30, spent=2)                      # already with QA
    make(make_ticket, project, qa, dev, "CRITICAL", ago=30, status="NEEDS_INFO")           # waiting on QA, not the developer
    make(make_ticket, project, qa, dev, "CRITICAL", ago=30, status="CLOSED")
    r, _ = row(client_for(qa), qa, dev)
    assert r["overdue_now"] == 0


def test_a_reopened_bug_restarts_its_clock(client_for, qa, dev, project, make_ticket):
    t = make(make_ticket, project, qa, dev, "CRITICAL", ago=100, spent=3)                  # first round was fine
    Ticket.objects.filter(pk=t.pk).update(status="REOPENED", reopen_count=1, updated_at=timezone.now() - timedelta(hours=2))
    TicketAssignment.objects.filter(ticket=t).update(part_done_at=None)
    r, _ = row(client_for(qa), qa, dev)
    assert r["overdue_now"] == 0                       # 2h into the second round, target 4h
    Ticket.objects.filter(pk=t.pk).update(updated_at=timezone.now() - timedelta(hours=9))
    r, _ = row(client_for(qa), qa, dev)
    assert r["overdue_now"] == 1 and r["overdue_items"][0]["over_by_hours"] == 5.0


def test_one_of_two_assignees_done_is_not_overdue_for_that_person(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa, assignees=[dev, dev2], priority="CRITICAL")
    assigned = timezone.now() - timedelta(hours=30)
    Ticket.objects.filter(pk=t.pk).update(first_assigned_at=assigned, status="IN_PROGRESS")
    TicketAssignment.objects.filter(ticket=t).update(assigned_at=assigned)
    TicketAssignment.objects.filter(ticket=t, user=dev).update(part_done_at=assigned + timedelta(hours=2))
    done, _ = row(client_for(qa), qa, dev)
    holding, _ = row(client_for(qa), qa, dev2)
    assert done["overdue_now"] == 0 and holding["overdue_now"] == 1


def test_targets_are_exposed_and_developers_only_see_their_own_overdue(client_for, qa, dev, dev2, team, make_ticket):
    make(make_ticket, team, qa, dev, "CRITICAL", ago=30)
    make(make_ticket, team, qa, dev2, "CRITICAL", ago=30)
    res = client_for(qa).get("/api/v1/analytics/developers/").data
    assert res["targets"]["ready"]["CRITICAL"] == 4 and res["targets"]["pickup"]["LOW"] == 8
    me = client_for(dev).get("/api/v1/analytics/me/").data
    assert len(me["overdue_items"]) == 1 and me["summary"]["overdue_now"] == 1 and me["targets"]["ready"]["HIGH"] == 8


def test_previous_period_also_has_on_time_rate(client_for, qa, dev, project, make_ticket):
    make(make_ticket, project, qa, dev, "CRITICAL", ago=24 * 40, spent=2)    # handed over ~40 days ago: in the previous 30-day window
    res = client_for(qa).get("/api/v1/analytics/developers/?days=30").data
    assert res["previous"]["on_time_rate"] == 1.0 and res["summary"]["on_time_rate"] is None
