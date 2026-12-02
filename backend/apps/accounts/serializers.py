from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

from .models import Role, User


class SlackNameMixin:
    """The Slack profile name is stored without a leading @, and the remembered Slack ID is dropped when the name changes."""

    def validate_slack_name(self, value):
        return value.strip().lstrip("@").strip()

    def update(self, instance, validated_data):
        if "slack_name" in validated_data and validated_data["slack_name"] != instance.slack_name:
            instance.slack_member_id = ""
        return super().update(instance, validated_data)


class UserSerializer(SlackNameMixin, serializers.ModelSerializer):
    """The authenticated user's own profile."""

    class Meta:
        model = User
        fields = ("id", "email", "full_name", "role", "slack_name", "slack_mentions_enabled")
        read_only_fields = ("id", "email", "role")


class UserBriefSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ("id", "full_name", "email", "role")


class LoginSerializer(TokenObtainPairSerializer):
    default_error_messages = {"no_active_account": "Incorrect email or password."}

    def validate(self, attrs):
        attrs[self.username_field] = attrs.get(self.username_field, "").strip().lower()
        data = super().validate(attrs)
        data["user"] = UserSerializer(self.user).data
        return data


class ManagedUserSerializer(SlackNameMixin, serializers.ModelSerializer):
    """What a super admin sees and edits when managing the team."""

    password = serializers.CharField(write_only=True, min_length=8, max_length=128, required=False)

    class Meta:
        model = User
        fields = ("id", "email", "full_name", "role", "slack_name", "slack_mentions_enabled", "is_active", "password", "date_joined")
        read_only_fields = ("id", "date_joined")

    def validate_email(self, value):
        value = value.strip().lower()
        qs = User.objects.filter(email=value)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A user with this email already exists.")
        return value

    def validate_password(self, value):
        validate_password(value)
        return value

    def validate(self, attrs):
        if self.instance is None and not attrs.get("password"):
            raise serializers.ValidationError({"password": "A password is required for new users."})
        return attrs

    def create(self, validated_data):
        password = validated_data.pop("password")
        return User.objects.create_user(password=password, **validated_data)

    def update(self, instance, validated_data):
        password = validated_data.pop("password", None)
        user = super().update(instance, validated_data)
        if password:
            user.set_password(password)
            user.save(update_fields=["password"])
        return user


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=8, max_length=128)

    def validate_new_password(self, value):
        validate_password(value)
        return value


ROLE_CHOICES = [r for r, _ in Role.choices]
