"""Per-project Slack connection (webhook, or channel ID + bot token) and tagging people by their Slack profile name."""

import pytest
import requests

from apps.notifications import slack, tasks

pytestmark = pytest.mark.django_db

HOOK = "https://hooks.slack.com/services/T000/B000/abcdef123456"


def patch(client, project, **body):
    return client.patch(f"/api/v1/projects/{project.id}/", body, format="json")


@pytest.fixture
def posts(monkeypatch):
    calls = {"bot": [], "hook": []}
    monkeypatch.setattr(slack, "post_message", lambda channel, text, thread_ts="", token=None: calls["bot"].append({"channel": channel, "text": text, "token": token}) or "ts-1")
    monkeypatch.setattr(slack, "post_webhook", lambda url, text: calls["hook"].append({"url": url, "text": text}))
    return calls


# ---- project configuration ---------------------------------------------------------------------

def test_webhook_mode_saved_but_secret_never_returned(client_for, qa, project):
    res = patch(client_for(qa), project, slack_mode="WEBHOOK", slack_webhook_url=HOOK)
    assert res.status_code == 200
    assert "slack_webhook_url" not in res.data and HOOK not in str(res.data)
    assert res.data["slack_webhook_hint"] == "…123456" and res.data["slack_connected"] is True
    project.refresh_from_db()
    assert project.slack_webhook_url == HOOK


def test_bot_mode_needs_channel_and_token(client_for, qa, project):
    c = client_for(qa)
    assert patch(c, project, slack_mode="BOT").status_code == 400  # no channel
    assert patch(c, project, slack_mode="BOT", slack_channel_id="C1").status_code == 400  # no token (and none on the server)
    res = patch(c, project, slack_mode="BOT", slack_channel_id="C1", slack_bot_token="xoxb-abcd1234")
    assert res.status_code == 200 and res.data["slack_bot_token_hint"] == "…1234" and "slack_bot_token" not in res.data


def test_bot_mode_may_use_the_server_token(client_for, qa, project, settings):
    settings.SLACK_BOT_TOKEN = "xoxb-server"
    assert patch(client_for(qa), project, slack_mode="BOT", slack_channel_id="C1").status_code == 200


@pytest.mark.parametrize("url", ["", "http://hooks.slack.com/x", "https://example.com/hook"])
def test_webhook_url_must_be_a_slack_webhook(client_for, qa, project, url):
    assert patch(client_for(qa), project, slack_mode="WEBHOOK", slack_webhook_url=url).status_code == 400


def test_secrets_are_kept_when_left_out_and_replaced_when_sent(client_for, qa, project):
    c = client_for(qa)
    patch(c, project, slack_mode="WEBHOOK", slack_webhook_url=HOOK)
    patch(c, project, name="Renamed")  # no secret in this request
    project.refresh_from_db()
    assert project.slack_webhook_url == HOOK
    patch(c, project, slack_webhook_url=HOOK + "9")
    project.refresh_from_db()
    assert project.slack_webhook_url.endswith("9")


def test_developers_cannot_see_or_set_slack_secrets(client_for, dev, project):
    project.slack_webhook_url, project.slack_mode = HOOK, "WEBHOOK"
    project.save()
    body = client_for(dev).get(f"/api/v1/projects/{project.id}/").data
    assert HOOK not in str(body)
    assert patch(client_for(dev), project, slack_webhook_url="https://hooks.slack.com/x").status_code == 403


def test_effective_mode(project):
    assert project.effective_slack_mode == "OFF"
    project.slack_channel_id = "C1"  # older projects: a channel alone means bot mode
    assert project.effective_slack_mode == "BOT"
    project.slack_mode = "OFF"
    assert project.effective_slack_mode == "OFF"
    project.slack_mode, project.slack_webhook_url = "WEBHOOK", ""
    assert project.effective_slack_mode == "OFF"


# ---- delivery ----------------------------------------------------------------------------------

def test_webhook_project_posts_to_its_webhook_without_threading(project, qa, make_ticket, posts, django_capture_on_commit_callbacks):
    project.slack_mode, project.slack_webhook_url = "WEBHOOK", HOOK
    project.save()
    with django_capture_on_commit_callbacks(execute=True):
        t = make_ticket(project, qa)
    assert len(posts["hook"]) == 1 and posts["hook"][0]["url"] == HOOK and "New bug" in posts["hook"][0]["text"]
    assert posts["bot"] == []
    t.refresh_from_db()
    assert t.slack_thread_ts == ""


def test_bot_project_uses_its_own_token_before_the_server_one(project, qa, make_ticket, posts, settings, django_capture_on_commit_callbacks):
    settings.SLACK_BOT_TOKEN = "xoxb-server"
    project.slack_mode, project.slack_channel_id, project.slack_bot_token = "BOT", "C9", "xoxb-project"
    project.save()
    with django_capture_on_commit_callbacks(execute=True):
        make_ticket(project, qa)
    assert posts["bot"][0]["token"] == "xoxb-project" and posts["bot"][0]["channel"] == "C9"


def test_mode_off_sends_nothing(project, qa, make_ticket, posts, django_capture_on_commit_callbacks):
    project.slack_mode, project.slack_channel_id = "OFF", "C1"
    project.save()
    with django_capture_on_commit_callbacks(execute=True):
        make_ticket(project, qa)
    assert posts == {"bot": [], "hook": []}


def test_slack_test_endpoint_works_for_webhooks(client_for, qa, project, posts):
    project.slack_mode, project.slack_webhook_url = "WEBHOOK", HOOK
    project.save()
    res = client_for(qa).post(f"/api/v1/projects/{project.id}/slack-test/").data
    assert res["ok"] is True and res["mode"] == "webhook" and res["live"] is True and len(posts["hook"]) == 1


def test_dead_webhook_is_explained(client_for, qa, project, monkeypatch):
    project.slack_mode, project.slack_webhook_url = "WEBHOOK", HOOK
    project.save()

    def boom(url, text):
        raise slack.SlackError("no_service")

    monkeypatch.setattr(slack, "post_webhook", boom)
    res = client_for(qa).post(f"/api/v1/projects/{project.id}/slack-test/").data
    assert res["ok"] is False and "no longer active" in res["error"]


def test_webhook_http_errors(monkeypatch):
    class Res:
        def __init__(self, code, text="", headers=None):
            self.status_code, self.text, self.headers = code, text, headers or {}

    monkeypatch.setattr(requests, "post", lambda *a, **k: Res(404, "no_service"))
    with pytest.raises(slack.SlackError) as e:
        slack.post_webhook(HOOK, "hi")
    assert e.value.code == "no_service"
    monkeypatch.setattr(requests, "post", lambda *a, **k: Res(429, "", {"Retry-After": "3"}))
    with pytest.raises(slack.Retry):
        slack.post_webhook(HOOK, "hi")
    monkeypatch.setattr(requests, "post", lambda *a, **k: Res(200, "ok"))
    slack.post_webhook(HOOK, "hi")


# ---- tagging by Slack profile name -------------------------------------------------------------

def test_profile_name_is_stored_without_at_and_resets_the_remembered_id(client_for, dev):
    dev.slack_member_id = "U111"
    dev.save()
    res = client_for(dev).patch("/api/v1/auth/me/", {"slack_name": "  @dana.dev "}, format="json")
    assert res.data["slack_name"] == "dana.dev" and "slack_member_id" not in res.data
    dev.refresh_from_db()
    assert dev.slack_member_id == ""  # the old ID belonged to the old name


def test_mention_uses_the_name_when_slack_is_not_connected(dev):
    dev.slack_name = "dana.dev"
    assert tasks.mention(dev, "") == "@dana.dev"
    dev.slack_name = ""
    assert tasks.mention(dev, "") == dev.full_name
    dev.slack_name, dev.slack_mentions_enabled = "dana.dev", False
    assert tasks.mention(dev, "xoxb") == dev.full_name  # opted out


def test_mention_finds_the_member_id_from_the_name_and_remembers_it(dev, monkeypatch):
    dev.slack_name = "dana.dev"
    dev.save()
    monkeypatch.setattr(slack, "lookup_user_id_by_name", lambda name, token=None: "U777" if name == "dana.dev" else "")
    assert tasks.mention(dev, "xoxb-test") == "<@U777>"
    dev.refresh_from_db()
    assert dev.slack_member_id == "U777"


def test_mention_falls_back_to_email_then_to_the_name(dev, monkeypatch):
    dev.slack_name = "dana.dev"
    monkeypatch.setattr(slack, "lookup_user_id_by_name", lambda name, token=None: "")
    monkeypatch.setattr(slack, "lookup_user_id", lambda email, token=None: "U555")
    assert tasks.mention(dev, "xoxb") == "<@U555>"
    dev.slack_member_id = ""
    monkeypatch.setattr(slack, "lookup_user_id", lambda email, token=None: "")
    assert tasks.mention(dev, "xoxb") == "@dana.dev"


def test_directory_lookup_matches_handle_display_and_real_name(monkeypatch, settings):
    slack._NAME_CACHE.clear()
    members = {"ok": True, "members": [
        {"id": "U1", "name": "dana.dev", "profile": {"display_name": "Dana D", "real_name": "Dana Dev"}},
        {"id": "U2", "name": "bot", "is_bot": True, "profile": {"display_name": "Helper"}},
        {"id": "U3", "name": "gone", "deleted": True, "profile": {}},
    ], "response_metadata": {"next_cursor": ""}}

    class Res:
        status_code, headers = 200, {}

        def json(self):
            return members

    monkeypatch.setattr(requests, "post", lambda *a, **k: Res())
    assert slack.lookup_user_id_by_name("@Dana.Dev", "xoxb-1") == "U1"
    assert slack.lookup_user_id_by_name("dana d", "xoxb-1") == "U1"
    assert slack.lookup_user_id_by_name("helper", "xoxb-1") == ""  # bots are not people
    assert slack.lookup_user_id_by_name("nobody", "xoxb-1") == ""
    assert slack.lookup_user_id_by_name("dana.dev", "") == ""  # no token, no lookup


def test_manage_users_exposes_slack_name_only(client_for, super_admin, dev):
    row = next(r for r in client_for(super_admin).get("/api/v1/users/manage/").data if r["id"] == dev.id)
    assert "slack_name" in row and "slack_member_id" not in row
