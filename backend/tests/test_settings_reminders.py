"""Team settings (targets and reminders) and the Slack reminders they control."""

from datetime import timedelta

import pytest
from django.core.management import call_command
from django.utils import timezone

from apps.notifications import reminders, slack
from apps.preferences import models as preferences
from apps.tickets.models import Ticket, TicketAssignment

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def round_the_clock(settings):
    settings.WORK_START_HOUR, settings.WORK_END_HOUR, settings.WORK_DAYS = 0, 24, (0, 1, 2, 3, 4, 5, 6)


GOOD = {"CRITICAL": 2, "HIGH": 6, "MEDIUM": 12, "LOW": 30}


# ---- settings API ------------------------------------------------------------------------------

def test_everyone_signed_in_can_read_the_settings(client_for, dev):
    res = client_for(dev).get("/api/v1/settings/")
    assert res.status_code == 200
    assert res.data["ready_targets"]["CRITICAL"] == 9 and res.data["pickup_targets"]["LOW"] == 18  # the shipped defaults
    assert res.data["remind_overdue"] is True and res.data["unassigned_after_hours"] == 9


def test_only_qa_side_can_change_them_and_it_is_recorded(client_for, qa, super_admin, dev):
    assert client_for(dev).patch("/api/v1/settings/", {"remind_overdue": False}, format="json").status_code == 403
    res = client_for(qa).patch("/api/v1/settings/", {"ready_targets": GOOD, "remind_overdue": False}, format="json")
    assert res.status_code == 200 and res.data["ready_targets"] == {k: float(v) for k, v in GOOD.items()} and res.data["updated_by_name"] == qa.full_name
    assert client_for(super_admin).patch("/api/v1/settings/", {"unassigned_after_hours": 4}, format="json").status_code == 200
    assert client_for(dev).get("/api/v1/settings/").data["remind_overdue"] is False  # cache refreshed on save


@pytest.mark.parametrize("body", [
    {"ready_targets": {"CRITICAL": 2, "HIGH": 6, "MEDIUM": 12}},                       # a priority missing
    {"ready_targets": {**GOOD, "CRITICAL": 20}},                                       # critical slower than high
    {"pickup_targets": {**GOOD, "HIGH": 0}},                                           # too small
    {"pickup_targets": {**GOOD, "LOW": 5000}},                                         # too large
    {"ready_targets": {**GOOD, "LOW": "soon"}},                                        # not a number
    {"unassigned_after_hours": 0},
])
def test_invalid_settings_rejected(client_for, qa, body):
    assert client_for(qa).patch("/api/v1/settings/", body, format="json").status_code == 400


def test_changed_targets_change_the_analytics(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev, priority="HIGH")
    assigned = timezone.now() - timedelta(hours=30)
    Ticket.objects.filter(pk=t.pk).update(created_at=assigned - timedelta(hours=1), first_assigned_at=assigned, ready_for_qa_at=assigned + timedelta(hours=10), status="READY_FOR_QA")
    TicketAssignment.objects.filter(ticket=t).update(assigned_at=assigned, part_done_at=assigned + timedelta(hours=10))
    rate = lambda: next(r for r in client_for(qa).get("/api/v1/analytics/developers/?days=0").data["developers"] if r["developer"]["id"] == dev.id)["on_time_rate"]  # noqa: E731
    assert rate() == 1.0  # 10h against the default 18h target for High
    client_for(qa).patch("/api/v1/settings/", {"ready_targets": {**GOOD, "HIGH": 8, "MEDIUM": 12, "LOW": 30}}, format="json")
    assert rate() == 0.0  # the same 10h is now late


# ---- reminders ---------------------------------------------------------------------------------

@pytest.fixture
def slack_project(project):
    project.slack_channel_id = "C1"
    project.save()
    return project


@pytest.fixture
def sent(monkeypatch):
    msgs = []
    monkeypatch.setattr(slack, "post_message", lambda channel, text, thread_ts="", **kw: msgs.append(text) or "ts")
    return msgs


def aged(ticket, hours, **extra):
    Ticket.objects.filter(pk=ticket.pk).update(created_at=timezone.now() - timedelta(hours=hours), **extra)
    TicketAssignment.objects.filter(ticket=ticket).update(assigned_at=timezone.now() - timedelta(hours=hours))


def test_overdue_reminder_goes_out_once_and_tags_the_owner(slack_project, qa, dev, make_ticket, sent, django_capture_on_commit_callbacks):
    dev.slack_name = "dana.dev"
    dev.save()
    t = make_ticket(slack_project, qa, assignee=dev, priority="CRITICAL")  # default target 9h
    aged(t, 20, status="IN_PROGRESS")
    sent.clear()
    with django_capture_on_commit_callbacks(execute=True):
        assert reminders.run() == {"overdue": 1, "unassigned": 0}
    assert len(sent) == 1 and "overdue" in sent[0] and "@dana.dev" in sent[0] and "target" in sent[0]
    with django_capture_on_commit_callbacks(execute=True):
        assert reminders.run()["overdue"] == 0  # never twice for the same round
    assert len(sent) == 1


def test_reopening_lets_the_reminder_fire_again(slack_project, qa, dev, make_ticket, client_for, sent, django_capture_on_commit_callbacks):
    t = make_ticket(slack_project, qa, assignee=dev, priority="CRITICAL")
    aged(t, 20, status="IN_PROGRESS")
    with django_capture_on_commit_callbacks(execute=True):
        reminders.run()
    Ticket.objects.filter(pk=t.pk).update(status="READY_FOR_QA")
    client_for(qa).post(f"/api/v1/tickets/{t.id}/status/", {"status": "REOPENED", "reason": "Still broken"}, format="json")
    t.refresh_from_db()
    assert t.overdue_reminded_at is None
    Ticket.objects.filter(pk=t.pk).update(updated_at=timezone.now() - timedelta(hours=15))  # 15h into the second round
    with django_capture_on_commit_callbacks(execute=True):
        assert reminders.run()["overdue"] == 1


def test_not_overdue_needs_info_archived_and_switched_off_get_no_reminder(slack_project, qa, dev, make_ticket, sent, client_for, django_capture_on_commit_callbacks):
    fresh = make_ticket(slack_project, qa, assignee=dev, priority="LOW")
    aged(fresh, 2, status="IN_PROGRESS")
    info = make_ticket(slack_project, qa, assignee=dev, priority="CRITICAL")
    aged(info, 50, status="NEEDS_INFO")
    with django_capture_on_commit_callbacks(execute=True):
        assert reminders.run() == {"overdue": 0, "unassigned": 0}
    late = make_ticket(slack_project, qa, assignee=dev, priority="CRITICAL")
    aged(late, 50, status="IN_PROGRESS")
    client_for(qa).patch("/api/v1/settings/", {"remind_overdue": False}, format="json")
    with django_capture_on_commit_callbacks(execute=True):
        assert reminders.run()["overdue"] == 0
    client_for(qa).patch("/api/v1/settings/", {"remind_overdue": True}, format="json")
    slack_project.is_archived = True
    slack_project.save()
    with django_capture_on_commit_callbacks(execute=True):
        assert reminders.run()["overdue"] == 0


def test_unassigned_reminder_after_the_configured_wait(slack_project, qa, dev, make_ticket, client_for, sent, django_capture_on_commit_callbacks):
    t = make_ticket(slack_project, qa)
    aged(t, 5)
    with django_capture_on_commit_callbacks(execute=True):
        assert reminders.run()["unassigned"] == 0  # 5h < the default 9h
    client_for(qa).patch("/api/v1/settings/", {"unassigned_after_hours": 4}, format="json")
    sent.clear()
    with django_capture_on_commit_callbacks(execute=True):
        assert reminders.run()["unassigned"] == 1
    assert "No owner" in sent[0] and "pick it up" in sent[0]
    with django_capture_on_commit_callbacks(execute=True):
        assert reminders.run()["unassigned"] == 0


def test_assigning_resets_the_unassigned_reminder(slack_project, qa, dev, make_ticket, client_for):
    t = make_ticket(slack_project, qa)
    Ticket.objects.filter(pk=t.pk).update(unassigned_reminded_at=timezone.now())
    client_for(qa).post(f"/api/v1/tickets/{t.id}/assign/", {"assignees": [{"user": dev.id}]}, format="json")
    t.refresh_from_db()
    assert t.unassigned_reminded_at is None


def test_management_command_and_scheduler_off_in_tests(slack_project, qa, make_ticket, capsys, settings):
    t = make_ticket(slack_project, qa)
    aged(t, 50)
    call_command("send_reminders")
    assert "unassigned: 1" in capsys.readouterr().out
    assert settings.REMINDER_INTERVAL_MINUTES == 0
    preferences.Preferences.objects.get(pk=1)  # the settings row exists
