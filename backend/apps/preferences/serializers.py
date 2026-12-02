from rest_framework import serializers

from .models import PRIORITIES, Preferences


def _targets(value: dict, label: str) -> dict:
    if not isinstance(value, dict) or set(value) != set(PRIORITIES):
        raise serializers.ValidationError(f"Give a number of hours for each of {', '.join(p.title() for p in PRIORITIES)}.")
    out = {}
    for key in PRIORITIES:
        try:
            hours = float(value[key])
        except (TypeError, ValueError):
            raise serializers.ValidationError(f"{key.title()}: enter a number of hours.")
        if not 0.25 <= hours <= 1000:
            raise serializers.ValidationError(f"{key.title()}: use between 0.25 and 1000 hours.")
        out[key] = round(hours, 2)
    # A more urgent priority must never be given more time than a less urgent one.
    for faster, slower in zip(PRIORITIES, PRIORITIES[1:]):
        if out[faster] > out[slower]:
            raise serializers.ValidationError(f"{label}: {faster.title()} ({out[faster]}h) can't take longer than {slower.title()} ({out[slower]}h).")
    return out


class PreferencesSerializer(serializers.ModelSerializer):
    updated_by_name = serializers.CharField(source="updated_by.full_name", read_only=True, default=None)

    class Meta:
        model = Preferences
        fields = ("pickup_targets", "ready_targets", "remind_overdue", "remind_unassigned", "unassigned_after_hours", "updated_at", "updated_by_name")
        read_only_fields = ("updated_at",)

    def validate_pickup_targets(self, value):
        return _targets(value, "Pick-up targets")

    def validate_ready_targets(self, value):
        return _targets(value, "Hand-to-QA targets")

    def validate_unassigned_after_hours(self, value):
        if not 0.5 <= value <= 500:
            raise serializers.ValidationError("Use between 0.5 and 500 hours.")
        return round(value, 2)
