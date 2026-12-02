import os

from django.core.management.base import BaseCommand

from apps.accounts.models import Role, User


class Command(BaseCommand):
    help = "Create the first Super Admin from ADMIN_EMAIL / ADMIN_PASSWORD (/ ADMIN_NAME) if no users exist. Does nothing otherwise."

    def handle(self, *args, **options):
        email, password = os.environ.get("ADMIN_EMAIL", "").strip().lower(), os.environ.get("ADMIN_PASSWORD", "")
        if not email or not password:
            return
        if User.objects.exists():
            self.stdout.write("Users already exist; not creating the admin.")
            return
        user = User(email=email, full_name=os.environ.get("ADMIN_NAME", "Admin"), role=Role.SUPER_ADMIN)
        user.set_password(password)
        user.save()
        self.stdout.write(self.style.SUCCESS(f"Created Super Admin {email}"))
