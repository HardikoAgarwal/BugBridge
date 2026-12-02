import logging

from django.conf import settings

from apps.accounts.models import User
from apps.jobs import runner
from apps.tickets.models import Ticket

from . import slack

logger = logging.getLogger(__name__)

PRIORITY_ICON = {"LOW": "🟢", "MEDIUM": "🟡", "HIGH": "🟠", "CRITICAL": "🔴"}


def ticket_url(ticket) -> str:
    return f"{settings.FRONTEND_URL}/tickets/{ticket.id}"


def link(ticket) -> str:
    return f"<{ticket_url(ticket)}|{ticket.key}>"


def mention(user, token: str = "") -> str:
    """@-tag someone. With a bot token we find their Slack ID from their profile name (or email) and ping them properly; without one we write
    @name, which Slack links when it matches. People who opted out, or have no Slack name, are just named."""
    if user is None:
        return "someone"
    if not user.slack_mentions_enabled:
        return user.full_name
    if user.slack_member_id:
        return f"<@{user.slack_member_id}>"
    if token:
        found = (slack.lookup_user_id_by_name(user.slack_name, token) if user.slack_name else "") or slack.lookup_user_id(user.email, token)
        if found:
            user.slack_member_id = found
            user.save(update_fields=["slack_member_id"])
            return f"<@{found}>"
    return f"@{user.slack_name}" if user.slack_name else user.full_name


def _who(user_id):
    return User.objects.filter(pk=user_id).first() if user_id else None


def mentions(ticket, token: str = "") -> str:
    users = [a.user for a in ticket.assignments.select_related("user")]
    return ", ".join(mention(u, token) for u in users) if users else ""


def build_message(ticket: Ticket, event: str, actor, extra: dict, token: str = "") -> str:
    name = actor.full_name if actor else "Someone"
    head = f"{link(ticket)} {ticket.title}"
    if event == "created":
        parts = [f"{PRIORITY_ICON.get(ticket.priority, '')} *New bug* {head}",
                 f"{ticket.get_priority_display()} priority · {ticket.get_severity_display()} severity · reported by {name}"]
        if ticket.assignments.exists():
            parts.append(f"Assigned to {mentions(ticket, token)}")
        else:
            parts.append("Unassigned, so any developer on the project can pick it up.")
        return "\n".join(parts)
    if event == "assigned":
        return f"{head}\n{mentions(ticket, token)} you're on this bug (assigned by {name})."
    if event == "picked_up":
        return f"{head}\n{name} picked this up."
    if event == "released":
        return f"{head}\n{name} released this back to the pool: _{extra.get('reason', '')}_"
    if event == "unassigned":
        return f"{head}\n{name} returned this to the pool."
    if event == "status":
        text = f"{head}\n{name} verified the fix and closed this bug." if extra.get("verified") else f"{head}\n{name} moved this to *{Ticket.Status(extra['to']).label}*."
        if extra.get("reason"):
            text += f" _{extra['reason']}_"
        if extra["to"] == "REOPENED" and ticket.assignments.exists():
            text += f"\n{mentions(ticket, token)} this needs another look."
        return text
    if event == "approval_requested":
        return f"{head}\n{name} asks to mark this *{extra['kind_label']}*: _{extra.get('reason', '')}_\nQA, please review."
    if event == "approval_decided":
        requester = _who(extra.get("requester_id"))
        verdict = "approved" if extra["approved"] else "rejected"
        text = f"{head}\n{name} {verdict} the *{extra['kind_label']}* request"
        if requester:
            text += f" from {mention(requester, token)}"
        text += "."
        if extra.get("note"):
            text += f" _{extra['note']}_"
        return text
    if event == "overdue":
        return f"⏰ {head}\n{mentions(ticket, token)} this is overdue: {extra['hours_open']}h used of its {extra['target_hours']}h target (working hours)."
    if event == "unassigned_reminder":
        return f"🕑 {head}\nNo owner after {extra['hours']}h. Anyone on {ticket.project.name} can pick it up."
    return f"{head}\n{event}"


def _on_failed(error, ticket_id=None, event=None, **_):
    # Slack is best-effort: the ticket change already succeeded. Leave a trace in the logs and the Job row.
    logger.warning("Slack notification %s for ticket %s gave up: %s", event, ticket_id, error)


class Target:
    """Where a project's messages go: a webhook URL, or a channel through a bot token ('' token = log to the console instead)."""

    def __init__(self, kind: str, *, url: str = "", channel: str = "", token: str = ""):
        self.kind, self.url, self.channel, self.token = kind, url, channel, token

    @property
    def live(self) -> bool:
        return self.kind == "webhook" or bool(self.token)


def target_for(project) -> Target | None:
    mode = project.effective_slack_mode
    if mode == project.SlackMode.WEBHOOK:
        return Target("webhook", url=project.slack_webhook_url)
    if mode == project.SlackMode.BOT:
        return Target("bot", channel=project.slack_channel_id, token=project.slack_bot_token or settings.SLACK_BOT_TOKEN)
    return None


def deliver(target: Target, text: str, thread_ts: str = "") -> str:
    """Send `text`; returns the message ts (empty for webhooks, which cannot thread)."""
    if target.kind == "webhook":
        slack.post_webhook(target.url, text)
        return ""
    return slack.post_message(target.channel, text, thread_ts=thread_ts, token=target.token)


@runner.task("slack.ticket_event", on_exhausted=_on_failed)
def ticket_event(ticket_id, event, actor_id=None, **extra):
    ticket = Ticket.objects.select_related("project").filter(pk=ticket_id).first()
    target = target_for(ticket.project) if ticket else None
    if target is None:
        return
    text = build_message(ticket, event, _who(actor_id), extra, target.token)
    ts = deliver(target, text, thread_ts=ticket.slack_thread_ts)
    if event == "created" and ts and not ticket.slack_thread_ts:
        # Later updates reply under the original message (bot mode only).
        Ticket.objects.filter(pk=ticket.pk).update(slack_thread_ts=ts)


def notify(ticket: Ticket, event: str, actor=None, **extra) -> None:
    """Queue a Slack message about `ticket`. Safe to call inside a transaction; sends after commit."""
    if target_for(ticket.project) is None:
        return
    runner.enqueue("slack.ticket_event", ticket_id=ticket.id, event=event, actor_id=actor.id if actor else None, **extra)


def send_test(project, user) -> dict:
    """Synchronous check for the project settings screen: did the message reach the channel?"""
    target = target_for(project)
    if target is None:
        return {"ok": False, "error": "Slack isn't set up for this project yet. Add a webhook, or a channel ID and bot token.", "live": False, "mode": ""}
    text = f"✅ BugBridge test message for *{project.name}* sent by {user.full_name}. Bug alerts for this project will appear here."
    try:
        deliver(target, text)
    except slack.SlackError as exc:
        return {"ok": False, "error": _explain(exc.code), "live": target.live, "mode": target.kind}
    except runner.Retry as exc:
        return {"ok": False, "error": f"Couldn't reach Slack ({exc}). Try again in a moment.", "live": target.live, "mode": target.kind}
    return {"ok": True, "live": target.live, "error": "", "mode": target.kind}


def _explain(code: str) -> str:
    return {
        "channel_not_found": "Slack can't find that channel ID. Check it, and make sure the bot was invited to the channel.",
        "not_in_channel": "The BugBridge bot isn't in that channel. Invite it with /invite.",
        "invalid_auth": "The Slack bot token is invalid.",
        "account_inactive": "The Slack bot token is inactive.",
        "is_archived": "That Slack channel is archived.",
        "no_service": "That webhook is no longer active. Create a new one in Slack.",
        "invalid_token": "That webhook URL is not valid.",
        "channel_is_archived": "That Slack channel is archived.",
    }.get(code, f"Slack said: {code}")
