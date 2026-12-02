from rest_framework.permissions import BasePermission

from apps.accounts.models import Role


class _RolePermission(BasePermission):
    roles: tuple = ()

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.role in self.roles)


class IsSuperAdmin(_RolePermission):
    message = "Only super admins can do this."
    roles = (Role.SUPER_ADMIN,)


class IsQA(_RolePermission):
    """The tracking side: QA admins, plus super admins who can do everything QA can."""

    message = "Only QA admins can do this."
    roles = (Role.QA, Role.SUPER_ADMIN)


class IsDeveloper(_RolePermission):
    message = "Only developers can do this."
    roles = (Role.DEVELOPER,)
