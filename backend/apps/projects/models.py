from django.conf import settings
from django.core.validators import RegexValidator
from django.db import models
from django.utils import timezone

key_validator = RegexValidator(r"^[A-Z][A-Z0-9]{1,5}$", "Use 2-6 capital letters or digits, starting with a letter (e.g. WEB).")


class Project(models.Model):
    name = models.CharField(max_length=120, unique=True)
    key = models.CharField(max_length=6, unique=True, validators=[key_validator], help_text="Prefix for ticket IDs, e.g. WEB -> WEB-12.")
    description = models.TextField(blank=True)
    # Where this project's bug notifications go. Two ways to connect: a channel webhook, or a channel ID plus a bot token
    # (the bot can also thread replies and look people up to @-tag them).
    class SlackMode(models.TextChoices):
        UNSET = "", "Not chosen"  # older projects: a channel ID alone means the bot mode
        OFF = "OFF", "Off"
        WEBHOOK = "WEBHOOK", "Channel webhook"
        BOT = "BOT", "Channel ID and bot token"

    slack_mode = models.CharField(max_length=8, choices=SlackMode.choices, blank=True, default=SlackMode.UNSET)
    slack_channel_id = models.CharField(max_length=40, blank=True)
    slack_webhook_url = models.CharField(max_length=300, blank=True)
    slack_bot_token = models.CharField(max_length=160, blank=True)
    is_archived = models.BooleanField(default=False, db_index=True)
    # Last ticket number handed out; incremented under a row lock so numbers never collide.
    ticket_counter = models.PositiveIntegerField(default=0, editable=False)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ("name",)

    @property
    def effective_slack_mode(self) -> str:
        """What is actually in use: WEBHOOK, BOT or OFF (a mode without what it needs counts as off)."""
        mode = self.slack_mode
        if mode == self.SlackMode.WEBHOOK:
            return self.SlackMode.WEBHOOK if self.slack_webhook_url else self.SlackMode.OFF
        if mode in (self.SlackMode.BOT, self.SlackMode.UNSET):
            return self.SlackMode.BOT if self.slack_channel_id else self.SlackMode.OFF
        return self.SlackMode.OFF

    def __str__(self):
        return f"{self.key} · {self.name}"


class ProjectMember(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="memberships")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="project_memberships")
    added_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [models.UniqueConstraint(fields=("project", "user"), name="uniq_project_member")]

    def __str__(self):
        return f"{self.user_id} in {self.project_id}"
