from django.conf import settings
from rest_framework import serializers

from apps.accounts.serializers import UserBriefSerializer

from .models import Project


class ProjectBriefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Project
        fields = ("id", "key", "name", "is_archived")


def _tail(value: str, keep: int) -> str:
    return f"…{value[-keep:]}" if value else ""


class ProjectSerializer(serializers.ModelSerializer):
    members = serializers.SerializerMethodField()
    # Secrets are accepted but never returned: only a short tail, so QA can tell what is saved. Leave them out of a request to keep the saved value.
    slack_webhook_url = serializers.CharField(write_only=True, required=False, allow_blank=True, max_length=300)
    slack_bot_token = serializers.CharField(write_only=True, required=False, allow_blank=True, max_length=160)
    slack_webhook_hint = serializers.SerializerMethodField()
    slack_bot_token_hint = serializers.SerializerMethodField()
    slack_connected = serializers.SerializerMethodField()
    open_ticket_count = serializers.IntegerField(read_only=True, default=0)
    unassigned_ticket_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Project
        fields = (
            "id", "name", "key", "description", "is_archived", "created_at",
            "slack_mode", "slack_channel_id", "slack_webhook_url", "slack_bot_token", "slack_webhook_hint", "slack_bot_token_hint", "slack_connected",
            "members", "open_ticket_count", "unassigned_ticket_count",
        )
        read_only_fields = ("is_archived", "created_at")

    def get_members(self, project):
        users = [m.user for m in project.memberships.all()]
        users.sort(key=lambda u: u.full_name.lower())
        return UserBriefSerializer(users, many=True).data

    def to_internal_value(self, data):
        # Accept "web" and store "WEB"; the format validator runs after this.
        if isinstance(data.get("key"), str):
            data = {**data, "key": data["key"].strip().upper()}
        return super().to_internal_value(data)

    def validate_key(self, value):
        # The key is baked into every ticket ID, so it can't change once tickets exist.
        if self.instance and value != self.instance.key and self.instance.ticket_counter:
            raise serializers.ValidationError("The key can't change once the project has tickets.")
        return value

    def validate_slack_channel_id(self, value):
        return value.strip()

    def validate_slack_webhook_url(self, value):
        return value.strip()

    def validate_slack_bot_token(self, value):
        return value.strip()

    def get_slack_webhook_hint(self, project) -> str:
        return _tail(project.slack_webhook_url, 6)

    def get_slack_bot_token_hint(self, project) -> str:
        return _tail(project.slack_bot_token, 4)

    def get_slack_connected(self, project) -> bool:
        return project.effective_slack_mode != Project.SlackMode.OFF

    def validate(self, attrs):
        """A chosen mode needs what it uses, whether it arrives now or is already saved."""
        saved = self.instance
        value = lambda name: attrs[name] if name in attrs else (getattr(saved, name) if saved else "")  # noqa: E731
        mode = value("slack_mode")
        if mode == Project.SlackMode.WEBHOOK:
            url = value("slack_webhook_url")
            if not url:
                raise serializers.ValidationError({"slack_webhook_url": "Paste the channel's webhook URL."})
            if not url.startswith("https://hooks.slack.com/"):
                raise serializers.ValidationError({"slack_webhook_url": "That doesn't look like a Slack webhook (https://hooks.slack.com/…)."})
        elif mode == Project.SlackMode.BOT:
            if not value("slack_channel_id"):
                raise serializers.ValidationError({"slack_channel_id": "Enter the channel ID, e.g. C0123456789."})
            if not value("slack_bot_token") and not settings.SLACK_BOT_TOKEN:
                raise serializers.ValidationError({"slack_bot_token": "Paste the bot token (starts with xoxb-)."})
        return attrs


class AddMemberSerializer(serializers.Serializer):
    user_id = serializers.IntegerField()
