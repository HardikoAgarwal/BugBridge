import pytest
from rest_framework.test import APIClient

from tests.conftest import PASSWORD

pytestmark = pytest.mark.django_db


def test_login_returns_tokens_and_profile(dev):
    res = APIClient().post("/api/v1/auth/login/", {"email": "DEV@bb.test ", "password": PASSWORD}, format="json")
    assert res.status_code == 200
    assert res.data["access"] and res.data["refresh"]
    assert res.data["user"]["role"] == "DEVELOPER"
    assert res.data["user"]["email"] == "dev@bb.test"


def test_login_wrong_password(dev):
    res = APIClient().post("/api/v1/auth/login/", {"email": dev.email, "password": "nope"}, format="json")
    assert res.status_code == 401
    assert res.data["error"]["message"] == "Incorrect email or password."


def test_deactivated_user_cannot_log_in(dev):
    dev.is_active = False
    dev.save()
    res = APIClient().post("/api/v1/auth/login/", {"email": dev.email, "password": PASSWORD}, format="json")
    assert res.status_code == 401


def test_me_requires_auth():
    assert APIClient().get("/api/v1/auth/me/").status_code == 401


def test_me_and_update_profile(client_for, dev):
    c = client_for(dev)
    assert c.get("/api/v1/auth/me/").data["full_name"] == "Dana Dev"
    res = c.patch("/api/v1/auth/me/", {"slack_name": "@dana.dev", "slack_mentions_enabled": False, "role": "SUPER_ADMIN"}, format="json")
    assert res.status_code == 200
    dev.refresh_from_db()
    assert dev.slack_name == "dana.dev"  # the @ is not stored
    assert dev.slack_mentions_enabled is False
    assert dev.role == "DEVELOPER"  # a user can't promote themselves


def test_refresh_for_deleted_user_is_401(dev):
    login = APIClient().post("/api/v1/auth/login/", {"email": dev.email, "password": PASSWORD}, format="json")
    dev.delete()
    res = APIClient().post("/api/v1/auth/refresh/", {"refresh": login.data["refresh"]}, format="json")
    assert res.status_code == 401


def test_change_password(client_for, dev):
    c = client_for(dev)
    bad = c.post("/api/v1/auth/change-password/", {"current_password": "wrong", "new_password": "BrandNew123"}, format="json")
    assert bad.status_code == 400
    ok = c.post("/api/v1/auth/change-password/", {"current_password": PASSWORD, "new_password": "BrandNew123"}, format="json")
    assert ok.status_code == 204
    dev.refresh_from_db()
    assert dev.check_password("BrandNew123")
