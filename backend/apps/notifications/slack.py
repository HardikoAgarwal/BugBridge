"""Thin Slack client: the Web API (bot token) and incoming webhooks. With no token, messages are logged instead so local demos work.

A token is passed per call, because each project can have its own bot. `token=None` means "the server-wide SLACK_BOT_TOKEN"; an empty string
means "no token", which logs instead of sending.
"""

import logging
import time

import requests
from django.conf import settings

from apps.jobs.runner import Retry

logger = logging.getLogger(__name__)
API = "https://slack.com/api/"
_NAME_CACHE: dict[str, tuple[float, dict[str, str]]] = {}
NAME_CACHE_SECONDS = 600


class SlackError(Exception):
    """Slack answered `ok: false` (or a webhook refused). `code` is Slack's error string, e.g. channel_not_found."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def _token(token):
    return settings.SLACK_BOT_TOKEN if token is None else token


def enabled(token=None) -> bool:
    return bool(_token(token))


def _call(method: str, token: str, **kwargs) -> dict:
    try:
        res = requests.post(API + method, headers={"Authorization": f"Bearer {token}"}, timeout=10, **kwargs)
    except requests.RequestException as exc:
        raise Retry(f"Slack unreachable: {exc}", delay=10) from exc
    if res.status_code == 429:
        raise Retry("Slack rate limited", delay=float(res.headers.get("Retry-After", 10)))
    if res.status_code >= 500:
        raise Retry(f"Slack {res.status_code}", delay=10)
    data = res.json()
    if not data.get("ok"):
        raise SlackError(data.get("error", "unknown_error"))
    return data


def post_message(channel: str, text: str, thread_ts: str = "", token=None) -> str:
    """Post `text` to `channel` (optionally as a thread reply). Returns the message ts."""
    token = _token(token)
    if not token:
        logger.info("[slack:console] #%s%s %s", channel, f" (thread {thread_ts})" if thread_ts else "", text)
        return thread_ts or f"console-{time.time():.6f}"
    payload = {"channel": channel, "text": text, "unfurl_links": False}
    if thread_ts:
        payload["thread_ts"] = thread_ts
    return _call("chat.postMessage", token, json=payload)["ts"]


def post_webhook(url: str, text: str) -> None:
    """Post to a channel's incoming webhook. Webhooks cannot thread replies or look anyone up."""
    try:
        res = requests.post(url, json={"text": text, "link_names": 1, "unfurl_links": False}, timeout=10)
    except requests.RequestException as exc:
        raise Retry(f"Slack unreachable: {exc}", delay=10) from exc
    if res.status_code == 429:
        raise Retry("Slack rate limited", delay=float(res.headers.get("Retry-After", 10)))
    if res.status_code >= 500:
        raise Retry(f"Slack {res.status_code}", delay=10)
    if res.status_code != 200:
        raise SlackError((res.text or "webhook_rejected").strip()[:60])


def lookup_user_id(email: str, token=None) -> str:
    """Slack member ID for an email address, or '' when unknown or there is no token."""
    token = _token(token)
    if not token:
        return ""
    try:
        return _call("users.lookupByEmail", token, data={"email": email})["user"]["id"]
    except (SlackError, Retry):
        return ""


def _directory(token: str) -> dict[str, str]:
    """Lower-cased handle, display name and real name -> member ID for the workspace, cached for a few minutes."""
    cached = _NAME_CACHE.get(token)
    if cached and time.time() - cached[0] < NAME_CACHE_SECONDS:
        return cached[1]
    names: dict[str, str] = {}
    cursor = ""
    for _ in range(25):
        data = _call("users.list", token, data={"limit": 200, "cursor": cursor})
        for m in data.get("members", []):
            if m.get("deleted") or m.get("is_bot"):
                continue
            profile = m.get("profile", {})
            for name in (m.get("name"), profile.get("display_name"), profile.get("real_name"), m.get("real_name")):
                if name:
                    names.setdefault(name.strip().lower(), m["id"])
        cursor = data.get("response_metadata", {}).get("next_cursor", "")
        if not cursor:
            break
    _NAME_CACHE[token] = (time.time(), names)
    return names


def lookup_user_id_by_name(name: str, token=None) -> str:
    """Slack member ID for a profile name (with or without @), or '' when not found. Needs the users:read scope."""
    token = _token(token)
    name = (name or "").strip().lstrip("@").lower()
    if not token or not name:
        return ""
    try:
        return _directory(token).get(name, "")
    except (SlackError, Retry):
        return ""
