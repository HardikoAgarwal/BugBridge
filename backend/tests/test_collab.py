import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

pytestmark = pytest.mark.django_db


def png(name="shot.png", size=100):
    return SimpleUploadedFile(name, b"\x89PNG" + b"0" * size, content_type="image/png")


def test_comment_thread_and_timeline_merge(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    assert client_for(dev).post(f"/api/v1/tickets/{t.id}/comments/", {"body": "Looking into it"}, format="json").status_code == 201
    client_for(qa).post(f"/api/v1/tickets/{t.id}/comments/", {"body": "Thanks!"}, format="json")
    items = client_for(dev).get(f"/api/v1/tickets/{t.id}/timeline/").data
    assert [i["type"] for i in items] == ["activity", "activity", "comment", "comment"]
    assert [i["body"] for i in items if i["type"] == "comment"] == ["Looking into it", "Thanks!"]
    assert items[2]["author"]["id"] == dev.id


def test_empty_comment_rejected(client_for, qa, project, make_ticket):
    t = make_ticket(project, qa)
    assert client_for(qa).post(f"/api/v1/tickets/{t.id}/comments/", {"body": "   "}, format="json").status_code == 400


def test_comment_visibility_follows_project_membership(client_for, qa, dev2, project, make_ticket):
    t = make_ticket(project, qa)
    assert client_for(dev2).post(f"/api/v1/tickets/{t.id}/comments/", {"body": "hi"}, format="json").status_code == 404
    assert client_for(dev2).get(f"/api/v1/tickets/{t.id}/timeline/").status_code == 404


def test_comment_with_attachment(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    res = client_for(dev).post(f"/api/v1/tickets/{t.id}/comments/", {"body": "Screenshot", "files": png()}, format="multipart")
    assert res.status_code == 201
    att = res.data["attachments"][0]
    assert att["original_name"] == "shot.png" and att["content_type"] == "image/png" and att["url"]
    assert client_for(qa).get(f"/api/v1/tickets/{t.id}/").data["attachment_count"] == 1


def test_attachment_only_comment_allowed(client_for, qa, project, make_ticket):
    t = make_ticket(project, qa)
    res = client_for(qa).post(f"/api/v1/tickets/{t.id}/comments/", {"files": png()}, format="multipart")
    assert res.status_code == 201 and res.data["body"] == ""


def test_ticket_attachments_and_activity_entry(client_for, qa, project, make_ticket):
    t = make_ticket(project, qa)
    res = client_for(qa).post(f"/api/v1/tickets/{t.id}/attachments/", {"files": [png("a.png"), png("b.png")]}, format="multipart")
    assert res.status_code == 201 and len(res.data) == 2
    assert t.activity.filter(kind="ATTACHED").get().data["names"] == ["a.png", "b.png"]
    assert client_for(qa).post(f"/api/v1/tickets/{t.id}/attachments/", {}, format="multipart").status_code == 400


@pytest.mark.parametrize("make_file, code", [
    (lambda: SimpleUploadedFile("run.exe", b"MZ", content_type="application/x-msdownload"), "file_type"),
    (lambda: SimpleUploadedFile("big.png", b"0" * (10 * 1024 * 1024 + 1), content_type="image/png"), "file_too_large"),
])
def test_bad_files_rejected(client_for, qa, project, make_ticket, make_file, code):
    t = make_ticket(project, qa)
    res = client_for(qa).post(f"/api/v1/tickets/{t.id}/attachments/", {"files": make_file()}, format="multipart")
    assert res.status_code == 400 and res.data["error"]["code"] == code


def test_too_many_files_rejected(client_for, qa, project, make_ticket):
    t = make_ticket(project, qa)
    res = client_for(qa).post(f"/api/v1/tickets/{t.id}/attachments/", {"files": [png(f"{i}.png") for i in range(6)]}, format="multipart")
    assert res.status_code == 400 and res.data["error"]["code"] == "too_many_files"


def test_list_attachments_includes_comment_files(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    client_for(qa).post(f"/api/v1/tickets/{t.id}/attachments/", {"files": png("a.png")}, format="multipart")
    client_for(dev).post(f"/api/v1/tickets/{t.id}/comments/", {"body": "see", "files": png("b.png")}, format="multipart")
    rows = client_for(dev).get(f"/api/v1/tickets/{t.id}/attachments/").data
    assert [r["original_name"] for r in rows] == ["a.png", "b.png"]


# ---- removing files ---------------------------------------------------------------------------

def upload(client, ticket, name="a.png"):
    return client.post(f"/api/v1/tickets/{ticket.id}/attachments/", {"files": png(name)}, format="multipart").data[0]["id"]


def test_uploader_and_qa_can_remove_a_file_and_it_is_logged(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    mine = upload(client_for(dev), t, "mine.png")
    theirs = upload(client_for(qa), t, "qa.png")
    assert client_for(dev).delete(f"/api/v1/tickets/{t.id}/attachments/{mine}/").status_code == 204
    assert client_for(qa).delete(f"/api/v1/tickets/{t.id}/attachments/{theirs}/").status_code == 204
    assert client_for(qa).get(f"/api/v1/tickets/{t.id}/attachments/").data == []
    assert [a.data["names"] for a in t.activity.filter(kind="DETACHED")] == [["mine.png"], ["qa.png"]]


def test_developer_cannot_remove_someone_elses_file(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    theirs = upload(client_for(qa), t)
    res = client_for(dev).delete(f"/api/v1/tickets/{t.id}/attachments/{theirs}/")
    assert res.status_code == 403 and res.data["error"]["code"] == "not_uploader"
    assert len(client_for(qa).get(f"/api/v1/tickets/{t.id}/attachments/").data) == 1


def test_remove_file_edge_cases(client_for, qa, dev2, project, make_ticket):
    t, other = make_ticket(project, qa), make_ticket(project, qa)
    fid = upload(client_for(qa), t)
    assert client_for(qa).delete(f"/api/v1/tickets/{other.id}/attachments/{fid}/").status_code == 404  # wrong ticket
    assert client_for(dev2).delete(f"/api/v1/tickets/{t.id}/attachments/{fid}/").status_code == 404  # can't see the ticket
    project.is_archived = True
    project.save()
    assert client_for(qa).delete(f"/api/v1/tickets/{t.id}/attachments/{fid}/").status_code == 409
