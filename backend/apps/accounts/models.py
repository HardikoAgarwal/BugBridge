from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models


class Role(models.TextChoices):
    SUPER_ADMIN = "SUPER_ADMIN", "Super Admin"
    QA = "QA", "QA Admin"
    DEVELOPER = "DEVELOPER", "Developer"


class UserManager(BaseUserManager):
    use_in_migrations = True

    def _create_user(self, email, password, **extra_fields):
        if not email:
            raise ValueError("Email is required")
        email = self.normalize_email(email).lower()
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", False)
        extra_fields.setdefault("is_superuser", False)
        return self._create_user(email, password, **extra_fields)

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("role", Role.SUPER_ADMIN)
        return self._create_user(email, password, **extra_fields)


class User(AbstractUser):
    """A BugBridge account. One company, so the role lives directly on the user."""

    username = None
    email = models.EmailField(unique=True)
    full_name = models.CharField(max_length=150)
    role = models.CharField(max_length=15, choices=Role.choices, default=Role.DEVELOPER, db_index=True)
    slack_name = models.CharField(max_length=80, blank=True, help_text="Their Slack profile name, used to @-tag them (without the @)")
    # Slack's own ID for them. Not entered by anyone: it is looked up from the name (or email) and remembered.
    slack_member_id = models.CharField(max_length=32, blank=True, editable=False)
    slack_mentions_enabled = models.BooleanField(default=True, help_text="Allow Slack to tag me directly")

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["full_name"]

    objects = UserManager()

    class Meta:
        ordering = ("full_name",)

    def __str__(self):
        return f"{self.full_name} <{self.email}>"

    @property
    def is_super_admin(self) -> bool:
        return self.role == Role.SUPER_ADMIN

    @property
    def is_qa(self) -> bool:
        return self.role == Role.QA

    @property
    def is_developer(self) -> bool:
        return self.role == Role.DEVELOPER

    @property
    def can_manage_tickets(self) -> bool:
        """QA admins and super admins act as the tracking / approving side."""
        return self.role in (Role.SUPER_ADMIN, Role.QA)
