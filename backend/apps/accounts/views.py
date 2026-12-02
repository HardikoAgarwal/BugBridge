from drf_spectacular.utils import extend_schema
from rest_framework import generics, status, viewsets
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import InvalidToken
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from common.exceptions import DomainError
from common.permissions import IsSuperAdmin

from .models import Role, User
from .serializers import (
    ChangePasswordSerializer,
    LoginSerializer,
    ManagedUserSerializer,
    UserBriefSerializer,
    UserSerializer,
)


@extend_schema(tags=["Auth"], summary="Log in with email and password; returns a JWT pair and the user profile")
class LoginView(TokenObtainPairView):
    serializer_class = LoginSerializer
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "login"


@extend_schema(tags=["Auth"], summary="Exchange a refresh token for a new access token")
class RefreshView(TokenRefreshView):
    """A token for a user that no longer exists is just an invalid token: answer 401, not 500."""

    def post(self, request, *args, **kwargs):
        try:
            return super().post(request, *args, **kwargs)
        except User.DoesNotExist:
            raise InvalidToken("The account for this token no longer exists.") from None


@extend_schema(tags=["Auth"], summary="The signed-in user; PATCH to update your name or Slack settings")
class MeView(generics.RetrieveUpdateAPIView):
    serializer_class = UserSerializer
    http_method_names = ("get", "patch")

    def get_object(self):
        return self.request.user


@extend_schema(tags=["Auth"], summary="Change your own password", request=ChangePasswordSerializer, responses={204: None})
class ChangePasswordView(APIView):
    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not request.user.check_password(serializer.validated_data["current_password"]):
            raise DomainError("Your current password is incorrect.", code="invalid_password", status_code=400)
        request.user.set_password(serializer.validated_data["new_password"])
        request.user.save(update_fields=["password"])
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(tags=["Users"], summary="Team directory (any signed-in user); filter with ?role=DEVELOPER")
class UserDirectoryView(generics.ListAPIView):
    serializer_class = UserBriefSerializer
    pagination_class = None
    permission_classes = (IsAuthenticated,)

    def get_queryset(self):
        qs = User.objects.filter(is_active=True)
        role = self.request.query_params.get("role")
        if role in Role.values:
            qs = qs.filter(role=role)
        return qs


@extend_schema(tags=["Users"])
class UserManagementViewSet(viewsets.ModelViewSet):
    """Super admins create, edit, deactivate and delete accounts. Nobody else can see this."""

    serializer_class = ManagedUserSerializer
    permission_classes = (IsAuthenticated, IsSuperAdmin)
    pagination_class = None
    http_method_names = ("get", "post", "patch", "delete")

    def get_queryset(self):
        return User.objects.all()

    def _guard_self(self, target):
        if target.pk == self.request.user.pk:
            raise DomainError("You can't deactivate, demote or delete your own account.", code="forbidden", status_code=403)

    def perform_update(self, serializer):
        target = serializer.instance
        data = serializer.validated_data
        if target.pk == self.request.user.pk and (data.get("is_active") is False or ("role" in data and data["role"] != target.role)):
            self._guard_self(target)
        serializer.save()

    def perform_destroy(self, instance):
        self._guard_self(instance)
        instance.delete()
