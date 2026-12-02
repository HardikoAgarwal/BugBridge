import pytest

from apps.projects.models import Project, ProjectMember

pytestmark = pytest.mark.django_db


def test_qa_creates_project_and_key_is_uppercased(client_for, qa):
    res = client_for(qa).post("/api/v1/projects/", {"name": "Mobile", "key": "mob", "slack_channel_id": " C0123 "}, format="json")
    assert res.status_code == 201
    assert res.data["key"] == "MOB"
    assert res.data["slack_channel_id"] == "C0123"


@pytest.mark.parametrize("key", ["A", "TOOLONGKEY", "1AB", "A-B"])
def test_invalid_keys_rejected(client_for, qa, key):
    res = client_for(qa).post("/api/v1/projects/", {"name": "X", "key": key}, format="json")
    assert res.status_code == 400


def test_duplicate_key_rejected(client_for, qa, project):
    res = client_for(qa).post("/api/v1/projects/", {"name": "Other", "key": "WEB"}, format="json")
    assert res.status_code == 400


def test_developer_cannot_create_or_edit(client_for, dev, project):
    c = client_for(dev)
    assert c.post("/api/v1/projects/", {"name": "N", "key": "NN"}, format="json").status_code == 403
    assert c.patch(f"/api/v1/projects/{project.id}/", {"name": "Z"}, format="json").status_code == 403
    assert c.post(f"/api/v1/projects/{project.id}/archive/").status_code == 403


def test_visibility_developer_sees_only_member_projects(client_for, qa, dev, dev2, project):
    Project.objects.create(name="Secret", key="SEC")
    assert {p["key"] for p in client_for(dev).get("/api/v1/projects/").data["results"]} == {"WEB"}
    assert client_for(dev2).get("/api/v1/projects/").data["results"] == []
    assert {p["key"] for p in client_for(qa).get("/api/v1/projects/").data["results"]} == {"WEB", "SEC"}
    secret = Project.objects.get(key="SEC")
    assert client_for(dev).get(f"/api/v1/projects/{secret.id}/").status_code == 404


def test_add_and_remove_member(client_for, qa, dev2, project):
    c = client_for(qa)
    res = c.post(f"/api/v1/projects/{project.id}/members/", {"user_id": dev2.id}, format="json")
    assert res.status_code == 201
    assert {m["id"] for m in res.data["members"]} >= {dev2.id}
    # Idempotent.
    assert c.post(f"/api/v1/projects/{project.id}/members/", {"user_id": dev2.id}, format="json").status_code == 201
    assert ProjectMember.objects.filter(project=project, user=dev2).count() == 1
    res = c.delete(f"/api/v1/projects/{project.id}/members/{dev2.id}/")
    assert res.status_code == 200
    assert not ProjectMember.objects.filter(project=project, user=dev2).exists()


def test_only_developers_can_be_members(client_for, qa, project):
    res = client_for(qa).post(f"/api/v1/projects/{project.id}/members/", {"user_id": qa.id}, format="json")
    assert res.status_code == 400
    assert client_for(qa).post(f"/api/v1/projects/{project.id}/members/", {"user_id": 99999}, format="json").status_code == 404


def test_removing_member_returns_their_tickets_to_pool(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    client_for(qa).delete(f"/api/v1/projects/{project.id}/members/{dev.id}/")
    t.refresh_from_db()
    assert not t.assignments.exists()


def test_archive_unarchive_and_no_delete(client_for, qa, project):
    c = client_for(qa)
    assert c.post(f"/api/v1/projects/{project.id}/archive/").data["is_archived"] is True
    assert c.post(f"/api/v1/projects/{project.id}/unarchive/").data["is_archived"] is False
    assert c.delete(f"/api/v1/projects/{project.id}/").status_code == 405


def test_key_locked_once_tickets_exist(client_for, qa, project, make_ticket):
    c = client_for(qa)
    assert c.patch(f"/api/v1/projects/{project.id}/", {"key": "WEB"}, format="json").status_code == 200
    make_ticket(project, qa)
    assert c.patch(f"/api/v1/projects/{project.id}/", {"key": "WBX"}, format="json").status_code == 400
    assert c.patch(f"/api/v1/projects/{project.id}/", {"name": "Web App 2"}, format="json").status_code == 200


def test_ticket_counts(client_for, qa, dev, project, make_ticket):
    make_ticket(project, qa)
    make_ticket(project, qa, assignee=dev)
    row = client_for(qa).get(f"/api/v1/projects/{project.id}/").data
    assert (row["open_ticket_count"], row["unassigned_ticket_count"]) == (2, 1)
    assert client_for(dev).get(f"/api/v1/projects/{project.id}/").data["open_ticket_count"] == 2


def test_requires_auth(client_for):
    assert client_for().get("/api/v1/projects/").status_code == 401
