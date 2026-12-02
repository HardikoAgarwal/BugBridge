import pytest

pytestmark = pytest.mark.django_db

MANAGE = "/api/v1/users/manage/"


def test_directory_visible_to_any_signed_in_user(client_for, dev, qa, super_admin):
    res = client_for(dev).get("/api/v1/users/")
    assert res.status_code == 200
    assert {u["email"] for u in res.data} == {dev.email, qa.email, super_admin.email}
    only_devs = client_for(dev).get("/api/v1/users/?role=DEVELOPER")
    assert [u["email"] for u in only_devs.data] == [dev.email]


def test_directory_hides_inactive_users(client_for, dev, dev2):
    dev2.is_active = False
    dev2.save()
    emails = [u["email"] for u in client_for(dev).get("/api/v1/users/").data]
    assert dev2.email not in emails


def test_directory_requires_auth(client_for):
    assert client_for().get("/api/v1/users/").status_code == 401


@pytest.mark.parametrize("who", ["dev", "qa"])
def test_only_super_admin_can_manage_users(client_for, request, who):
    user = request.getfixturevalue(who)
    c = client_for(user)
    assert c.get(MANAGE).status_code == 403
    assert c.post(MANAGE, {"email": "x@bb.test", "full_name": "X Y", "role": "DEVELOPER", "password": "Passw0rd!"}, format="json").status_code == 403


def test_super_admin_creates_user_with_role(client_for, super_admin):
    c = client_for(super_admin)
    res = c.post(MANAGE, {"email": "New@BB.test", "full_name": "Nina New", "role": "QA", "password": "Passw0rd!"}, format="json")
    assert res.status_code == 201, res.data
    assert res.data["email"] == "new@bb.test"
    assert res.data["role"] == "QA"
    assert "password" not in res.data


def test_create_requires_password_and_unique_email(client_for, super_admin, dev):
    c = client_for(super_admin)
    assert c.post(MANAGE, {"email": "a@bb.test", "full_name": "A B", "role": "QA"}, format="json").status_code == 400
    dup = c.post(MANAGE, {"email": dev.email, "full_name": "A B", "role": "QA", "password": "Passw0rd!"}, format="json")
    assert dup.status_code == 400


def test_super_admin_updates_role_and_password(client_for, super_admin, dev):
    c = client_for(super_admin)
    res = c.patch(f"{MANAGE}{dev.id}/", {"role": "QA", "password": "NewPassw0rd!"}, format="json")
    assert res.status_code == 200
    dev.refresh_from_db()
    assert dev.role == "QA" and dev.check_password("NewPassw0rd!")


def test_super_admin_cannot_demote_deactivate_or_delete_self(client_for, super_admin):
    c = client_for(super_admin)
    assert c.patch(f"{MANAGE}{super_admin.id}/", {"role": "QA"}, format="json").status_code == 403
    assert c.patch(f"{MANAGE}{super_admin.id}/", {"is_active": False}, format="json").status_code == 403
    assert c.delete(f"{MANAGE}{super_admin.id}/").status_code == 403
    # but editing harmless fields of yourself is fine
    assert c.patch(f"{MANAGE}{super_admin.id}/", {"full_name": "Sam S."}, format="json").status_code == 200


def test_super_admin_can_delete_other_user(client_for, super_admin, dev):
    assert client_for(super_admin).delete(f"{MANAGE}{dev.id}/").status_code == 204


def test_seed_users_command_is_idempotent():
    from django.core.management import call_command

    from apps.accounts.models import User

    call_command("seed_users")
    call_command("seed_users")
    assert User.objects.count() == 5
    assert User.objects.get(email="qa@bugbridge.test").role == "QA"


def test_seed_demo_builds_a_consistent_workspace(db):
    from django.core.management import call_command

    from apps.tickets.models import Ticket

    call_command("seed_demo", verbosity=0)
    assert Ticket.objects.count() == 14
    assert Ticket.objects.filter(assignments__label="Backend").exists()  # a frontend + backend ticket
    assert set(Ticket.objects.values_list("status", flat=True)) >= {"OPEN", "IN_PROGRESS", "READY_FOR_QA", "CLOSED", "REOPENED", "WONT_FIX"}
    call_command("seed_demo", verbosity=0)  # idempotent without --reset
    assert Ticket.objects.count() == 14
