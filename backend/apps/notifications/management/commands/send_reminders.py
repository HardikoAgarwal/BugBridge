from django.core.management.base import BaseCommand

from apps.notifications import reminders


class Command(BaseCommand):
    help = "Send the overdue and unassigned-bug Slack reminders now (for cron, or to try them out)."

    def handle(self, *args, **options):
        sent = reminders.run()
        self.stdout.write(f"overdue: {sent['overdue']}, unassigned: {sent['unassigned']}")
