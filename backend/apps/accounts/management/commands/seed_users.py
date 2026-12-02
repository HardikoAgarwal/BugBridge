from django.core.management.base import BaseCommand

from apps.accounts.models import Role, User

DEMO_PASSWORD = "Passw0rd!"

DEMO_USERS = [
    ("admin@bugbridge.test", "Sam Admin", Role.SUPER_ADMIN),
    ("qa@bugbridge.test", "Quinn QA", Role.QA),
    ("maya@bugbridge.test", "Maya Developer", Role.DEVELOPER),
    ("raj@bugbridge.test", "Raj Developer", Role.DEVELOPER),
    ("lena@bugbridge.test", "Lena Developer", Role.DEVELOPER),
]


class Command(BaseCommand):
    help = "Create (or reset) the local demo accounts. Safe to run repeatedly."

    def handle(self, *args, **options):
        for email, name, role in DEMO_USERS:
            user, created = User.objects.get_or_create(email=email, defaults={"full_name": name, "role": role})
            user.full_name, user.role, user.is_active = name, role, True
            user.slack_name = user.slack_name or email.split("@")[0]
            user.set_password(DEMO_PASSWORD)
            user.save()
            self.stdout.write(f"{'created' if created else 'reset  '} {role:<12} {email}")
        self.stdout.write(self.style.SUCCESS(f"Done. Password for all: {DEMO_PASSWORD}"))
