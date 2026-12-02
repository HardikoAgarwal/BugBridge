from django.apps import AppConfig


class NotificationsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.notifications"
    label = "notifications"

    def ready(self):
        import sys

        from . import scheduler, tasks  # noqa: F401  (tasks registers the job handlers)

        # Only a real server runs the reminder timer, not migrations, shells or tests.
        if any(part.endswith("daphne") or part == "runserver" for part in sys.argv):
            scheduler.start()
