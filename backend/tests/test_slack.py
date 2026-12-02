import pytest
import requests

from apps.jobs.models import Job, JobStatus
from apps.notifications import slack, tasks
from apps.tickets.models import Ticket

pytestmark = pytest.mark.django_db


@pytest.fixture
def sent(monkeypatch):
    """Capture Slack posts instead of calling the network."""
    calls = []

    def fake(channel, text, thread_ts="", **kw):
        calls.append({"channel": channel, "text": text, "thread_ts": thread_ts})
        return thread_ts or f"ts-{len(calls)}"

    monkeypatch.setattr(slack, "post_message", fake)
    return calls


@pytest.fixture
def slack_project(project):
    project.slack_channel_id = "C123"
    project.save()
    return project


def test_new_bug_posts_to_project_channel_and_stores_thread(slack_project, qa, make_ticket, sent, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        t = make_ticket(slack_project, qa)
    assert len(sent) == 1 and sent[0]["channel"] == "C123"
    assert t.key in sent[0]["text"] and "New bug" in sent[0]["text"] and "Unassigned" in sent[0]["text"]
    t.refresh_from_db()
    assert t.slack_thread_ts == "ts-1"


def test_assignment_tags_developers_and_replies_in_thread(slack_project, qa, dev, dev2, team, make_ticket, sent, client_for, django_capture_on_commit_callbacks):
    dev.slack_member_id, dev2.slack_member_id = "U111", "U222"
    dev.save(); dev2.save()
    with django_capture_on_commit_callbacks(execute=True):
        t = make_ticket(slack_project, qa)
    with django_capture_on_commit_callbacks(execute=True):
        client_for(qa).post(f"/api/v1/tickets/{t.id}/assign/", {"assignees": [{"user": dev.id}, {"user": dev2.id}]}, format="json")
    msg = sent[-1]
    assert "<@U111>" in msg["text"] and "<@U222>" in msg["text"]
    assert msg["thread_ts"] == "ts-1"


def test_created_with_assignee_mentions_them(slack_project, qa, dev, make_ticket, sent, django_capture_on_commit_callbacks):
    dev.slack_member_id = "U111"
    dev.save()
    with django_capture_on_commit_callbacks(execute=True):
        make_ticket(slack_project, qa, assignee=dev)
    assert "<@U111>" in sent[0]["text"]


def test_mentions_respect_opt_out_and_missing_id(slack_project, qa, dev, dev2, team, make_ticket, sent, django_capture_on_commit_callbacks):
    dev.slack_member_id, dev.slack_mentions_enabled = "U111", False
    dev.save()
    with django_capture_on_commit_callbacks(execute=True):
        make_ticket(slack_project, qa, assignees=[dev, dev2])
    text = sent[0]["text"]
    assert "<@U111>" not in text and dev.full_name in text and dev2.full_name in text


def test_status_reopen_and_approval_messages(slack_project, qa, dev, make_ticket, sent, client_for, django_capture_on_commit_callbacks):
    dev.slack_member_id = "U111"
    dev.save()
    t = make_ticket(slack_project, qa, assignee=dev)
    d, q = client_for(dev), client_for(qa)
    with django_capture_on_commit_callbacks(execute=True):
        d.post(f"/api/v1/tickets/{t.id}/status/", {"status": "IN_PROGRESS"}, format="json")
        d.post(f"/api/v1/tickets/{t.id}/status/", {"status": "READY_FOR_QA"}, format="json")
        q.post(f"/api/v1/tickets/{t.id}/status/", {"status": "REOPENED", "reason": "Still broken"}, format="json")
    texts = [c["text"] for c in sent]
    assert any("Ready for QA" in x for x in texts)
    reopened = next(x for x in texts if "Reopened" in x)
    assert "Still broken" in reopened and "<@U111>" in reopened


def test_approval_request_and_decision_messages(slack_project, qa, dev, make_ticket, sent, client_for, django_capture_on_commit_callbacks):
    t = make_ticket(slack_project, qa, assignee=dev)
    with django_capture_on_commit_callbacks(execute=True):
        res = client_for(dev).post(f"/api/v1/tickets/{t.id}/approvals/", {"kind": "WONT_FIX", "reason": "By design"}, format="json")
        client_for(qa).post(f"/api/v1/tickets/{t.id}/approvals/{res.data['id']}/decide/", {"approve": False, "note": "Please fix"}, format="json")
    assert any("asks to mark this *Won't fix*" in c["text"] for c in sent)
    assert any("rejected" in c["text"] and "Please fix" in c["text"] for c in sent)


def test_no_channel_means_no_job(project, qa, make_ticket, sent, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        make_ticket(project, qa)
    assert sent == [] and Job.objects.filter(name="slack.ticket_event").count() == 0


def test_slack_failure_never_breaks_the_ticket_action(slack_project, qa, make_ticket, monkeypatch, django_capture_on_commit_callbacks):
    def boom(*a, **k):
        raise slack.SlackError("channel_not_found")

    monkeypatch.setattr(slack, "post_message", boom)
    with django_capture_on_commit_callbacks(execute=True):
        t = make_ticket(slack_project, qa)
    assert Ticket.objects.filter(pk=t.pk).exists()
    job = Job.objects.get(name="slack.ticket_event")
    assert job.status == JobStatus.FAILED and "channel_not_found" in job.last_error


def test_console_mode_logs_when_no_token(slack_project, qa, make_ticket, caplog, django_capture_on_commit_callbacks):
    import logging

    with caplog.at_level(logging.INFO, logger="apps.notifications.slack"), django_capture_on_commit_callbacks(execute=True):
        make_ticket(slack_project, qa)
    assert any("[slack:console]" in r.message and "#C123" in r.message for r in caplog.records)


def test_real_client_retries_on_rate_limit(monkeypatch, settings):
    settings.SLACK_BOT_TOKEN = "xoxb-test"

    class Res:
        status_code, headers = 429, {"Retry-After": "7"}

    monkeypatch.setattr(requests, "post", lambda *a, **k: Res())
    with pytest.raises(slack.Retry) as exc:
        slack.post_message("C1", "hi")
    assert exc.value.delay == 7


def test_real_client_parses_ok_and_errors(monkeypatch, settings):
    settings.SLACK_BOT_TOKEN = "xoxb-test"

    class Res:
        status_code, headers = 200, {}

        def __init__(self, body):
            self.body = body

        def json(self):
            return self.body

    monkeypatch.setattr(requests, "post", lambda *a, **k: Res({"ok": True, "ts": "1.2"}))
    assert slack.post_message("C1", "hi") == "1.2"
    monkeypatch.setattr(requests, "post", lambda *a, **k: Res({"ok": False, "error": "not_in_channel"}))
    with pytest.raises(slack.SlackError):
        slack.post_message("C1", "hi")


def test_lookup_fills_slack_id_when_token_present(monkeypatch, dev, settings):
    settings.SLACK_BOT_TOKEN = "xoxb-test"
    monkeypatch.setattr(slack, "lookup_user_id", lambda email, token=None: "U999")
    assert tasks.mention(dev, "xoxb-test") == "<@U999>"
    dev.refresh_from_db()
    assert dev.slack_member_id == "U999"


# ---- project settings: test message ------------------------------------------------------------

def test_slack_test_endpoint(client_for, qa, dev, slack_project, sent):
    res = client_for(qa).post(f"/api/v1/projects/{slack_project.id}/slack-test/")
    assert res.data["ok"] is True and sent[-1]["channel"] == "C123" and "test message" in sent[-1]["text"]
    assert client_for(dev).post(f"/api/v1/projects/{slack_project.id}/slack-test/").status_code == 403


def test_slack_test_without_channel_and_with_bad_channel(client_for, qa, project, monkeypatch):
    res = client_for(qa).post(f"/api/v1/projects/{project.id}/slack-test/")
    assert res.data["ok"] is False and "isn't set up" in res.data["error"]
    project.slack_channel_id = "BAD"
    project.save()

    def boom(*a, **k):
        raise slack.SlackError("not_in_channel")

    monkeypatch.setattr(slack, "post_message", boom)
    res = client_for(qa).post(f"/api/v1/projects/{project.id}/slack-test/")
    assert res.data["ok"] is False and "invite" in res.data["error"].lower()


def test_closing_a_ready_fix_says_verified_and_closed(slack_project, qa, dev, make_ticket, sent, client_for, django_capture_on_commit_callbacks):
    t = make_ticket(slack_project, qa, assignee=dev)
    d = client_for(dev)
    d.post(f"/api/v1/tickets/{t.id}/status/", {"status": "IN_PROGRESS"}, format="json")
    d.post(f"/api/v1/tickets/{t.id}/status/", {"status": "READY_FOR_QA"}, format="json")
    with django_capture_on_commit_callbacks(execute=True):
        client_for(qa).post(f"/api/v1/tickets/{t.id}/status/", {"status": "CLOSED"}, format="json")
    assert any("verified the fix and closed" in c["text"] for c in sent)
