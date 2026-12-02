"""Analytics durations only count working time: 10:00-19:00, Monday to Friday (Asia/Kolkata by default)."""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from apps.analytics import metrics
from apps.tickets.models import Ticket, TicketAssignment

pytestmark = pytest.mark.django_db
IST = ZoneInfo("Asia/Kolkata")


def at(day, hour, minute=0):
    """A moment in the work timezone. 2026-11-30 is a Monday."""
    return datetime(2026, 11, day, hour, minute, tzinfo=IST)


def hrs(delta):
    return delta.total_seconds() / 3600


def test_inside_one_working_day():
    assert hrs(metrics.work_time(at(30, 11), at(30, 15))) == 4


def test_overnight_counts_only_the_working_parts():
    # Monday 18:00 -> Tuesday 11:00: one hour before 19:00, one hour after 10:00.
    assert hrs(metrics.work_time(at(30, 18), datetime(2026, 12, 1, 11, tzinfo=IST))) == 2


def test_weekend_is_skipped():
    # Friday 4 Dec 18:00 -> Monday 7 Dec 11:00: 1h Friday + 1h Monday.
    assert hrs(metrics.work_time(datetime(2026, 12, 4, 18, tzinfo=IST), datetime(2026, 12, 7, 11, tzinfo=IST))) == 2


def test_nothing_counts_outside_hours_or_on_a_weekend():
    assert metrics.work_time(at(30, 20), datetime(2026, 12, 1, 9, tzinfo=IST)) == timedelta(0)  # evening to next morning
    assert metrics.work_time(datetime(2026, 12, 5, 11, tzinfo=IST), datetime(2026, 12, 6, 17, tzinfo=IST)) == timedelta(0)  # Saturday to Sunday


def test_whole_working_days_are_nine_hours_each():
    assert hrs(metrics.work_time(datetime(2026, 11, 30, 8, tzinfo=IST), datetime(2026, 12, 2, 21, tzinfo=IST))) == 27  # Mon, Tue, Wed


def test_empty_or_backwards_ranges_are_zero():
    assert metrics.work_time(None, at(30, 12)) == timedelta(0)
    assert metrics.work_time(at(30, 15), at(30, 11)) == timedelta(0)


def test_other_timezones_are_converted_first():
    utc = ZoneInfo("UTC")
    # 05:00 UTC is 10:30 IST, 08:00 UTC is 13:30 IST.
    assert hrs(metrics.work_time(datetime(2026, 11, 30, 5, 0, tzinfo=utc), datetime(2026, 11, 30, 8, 0, tzinfo=utc))) == 3


def test_settings_change_the_window(settings):
    settings.WORK_START_HOUR, settings.WORK_END_HOUR = 9, 17
    assert hrs(metrics.work_time(at(30, 8), at(30, 20))) == 8
    settings.WORK_DAYS = (0, 1, 2, 3, 4, 5)
    assert hrs(metrics.work_time(datetime(2026, 12, 5, 9, tzinfo=IST), datetime(2026, 12, 5, 17, tzinfo=IST))) == 8  # Saturday now counts


def test_developer_times_use_working_hours(client_for, qa, dev, project, make_ticket):
    """Picked up Friday 17:00, handed to QA Monday 12:00: 2h on Friday + 2h on Monday, not 67 elapsed hours."""
    t = make_ticket(project, qa, assignee=dev)
    created, assigned = datetime(2026, 12, 4, 10, tzinfo=IST), datetime(2026, 12, 4, 17, tzinfo=IST)
    ready = datetime(2026, 12, 7, 12, tzinfo=IST)
    Ticket.objects.filter(pk=t.pk).update(created_at=created, first_assigned_at=assigned, ready_for_qa_at=ready)
    TicketAssignment.objects.filter(ticket=t).update(assigned_at=assigned, part_done_at=ready)
    row = next(r for r in client_for(qa).get("/api/v1/analytics/developers/?days=0").data["developers"] if r["developer"]["id"] == dev.id)
    assert row["avg_pickup_hours"] == 7.0  # created 10:00 -> picked up 17:00, same day
    assert row["avg_to_ready_hours"] == 4.0


def test_api_reports_the_working_window(client_for, qa):
    for url in ("overview", "developers", "projects"):
        wh = client_for(qa).get(f"/api/v1/analytics/{url}/").data["working_hours"]
        assert (wh["start"], wh["end"], wh["days"], wh["timezone"]) == (10, 19, [0, 1, 2, 3, 4], "Asia/Kolkata")
