from django.conf import settings
from django.core.cache import cache
from django.db import models

CACHE_KEY = "bugbridge:preferences"
PRIORITIES = ("CRITICAL", "HIGH", "MEDIUM", "LOW")


def default_pickup():
    return dict(settings.TARGET_PICKUP_HOURS)


def default_ready():
    return dict(settings.TARGET_READY_HOURS)


class Preferences(models.Model):
    """The one set of team-wide settings (this is a single-company app, so there is exactly one row)."""

    # Hours, in working time, allowed per priority. Drive the on-time rate, the overdue flags and the red/amber/green colours.
    pickup_targets = models.JSONField(default=default_pickup)  # report -> someone owns it
    ready_targets = models.JSONField(default=default_ready)  # assigned -> the developer hands their part to QA
    remind_overdue = models.BooleanField(default=True)
    remind_unassigned = models.BooleanField(default=True)
    unassigned_after_hours = models.FloatField(default=9)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        verbose_name_plural = "preferences"

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)
        cache.delete(CACHE_KEY)

    def as_dict(self) -> dict:
        return {
            "pickup": self.pickup_targets, "ready": self.ready_targets, "remind_overdue": self.remind_overdue,
            "remind_unassigned": self.remind_unassigned, "unassigned_after_hours": self.unassigned_after_hours,
        }


def current() -> dict:
    """The settings as a plain dict, cached for a few minutes (analytics reads them for every row)."""
    data = cache.get(CACHE_KEY)
    if data is None:
        data = Preferences.objects.get_or_create(pk=1)[0].as_dict()
        cache.set(CACHE_KEY, data, 300)
    return data
