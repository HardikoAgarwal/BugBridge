"""One ticket, several developers (e.g. frontend + backend)."""

import pytest

pytestmark = pytest.mark.django_db


def who(data):
    return sorted(a["user"]["id"] for a in data["assignees"])


def assign(client, ticket, *entries):
    return client.post(f"/api/v1/tickets/{ticket.id}/assign/", {"assignees": list(entries)}, format="json")


def move(client, ticket, to, reason=""):
    return client.post(f"/api/v1/tickets/{ticket.id}/status/", {"status": to, "reason": reason}, format="json")


def test_create_with_two_labelled_assignees(client_for, qa, dev, dev2, team):
    res = client_for(qa).post("/api/v1/tickets/", {
        "project": team.id, "title": "Checkout fails", "description": "500 on pay", "priority": "HIGH", "severity": "MAJOR",
        "assignees": [{"user": dev.id, "label": "Frontend"}, {"user": dev2.id, "label": "Backend"}],
    }, format="json")
    assert res.status_code == 201
    assert {(a["user"]["id"], a["label"]) for a in res.data["assignees"]} == {(dev.id, "Frontend"), (dev2.id, "Backend")}


def test_same_developer_twice_rejected(client_for, qa, dev, team):
    res = client_for(qa).post("/api/v1/tickets/", {
        "project": team.id, "title": "x", "description": "y", "priority": "LOW", "severity": "MINOR",
        "assignees": [{"user": dev.id}, {"user": dev.id}],
    }, format="json")
    assert res.status_code == 400


def test_each_assignee_sees_it_and_it_is_not_in_the_pool(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa, assignees=[dev, dev2])
    for d in (dev, dev2):
        assert [r["id"] for r in client_for(d).get("/api/v1/tickets/?assignee=me").data["results"]] == [t.id]
    assert client_for(dev).get("/api/v1/tickets/?assignee=unassigned").data["results"] == []


def test_qa_adds_and_removes_one_assignee_keeping_the_other(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa, assignee=dev)
    q = client_for(qa)
    res = assign(q, t, {"user": dev.id, "label": "Frontend"}, {"user": dev2.id, "label": "Backend"})
    assert who(res.data) == sorted([dev.id, dev2.id])
    added = t.activity.filter(kind="ASSIGNED").last().data["added"]
    assert [a["id"] for a in added] == [dev2.id]  # only the new person is logged as added
    assert who(assign(q, t, {"user": dev2.id}).data) == [dev2.id]


def test_ticket_only_ready_when_every_assignee_marks_their_part(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa, assignees=[dev, dev2])
    d1, d2 = client_for(dev), client_for(dev2)
    move(d1, t, "IN_PROGRESS")
    res = move(d1, t, "READY_FOR_QA")
    assert res.data["status"] == "IN_PROGRESS"  # backend part still open
    assert [a["part_done_at"] is not None for a in res.data["assignees"] if a["user"]["id"] == dev.id] == [True]
    assert "READY_FOR_QA" not in client_for(dev).get(f"/api/v1/tickets/{t.id}/").data["allowed_moves"]
    assert move(d1, t, "READY_FOR_QA").status_code == 409  # can't mark twice
    res = move(d2, t, "READY_FOR_QA")
    assert res.data["status"] == "READY_FOR_QA"
    t.refresh_from_db()
    assert t.ready_for_qa_at is not None
    assert t.activity.filter(kind="PART_READY").count() == 2


def test_reopen_resets_every_part(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa, assignees=[dev, dev2])
    for d in (dev, dev2):
        move(client_for(d), t, "IN_PROGRESS")
        move(client_for(d), t, "READY_FOR_QA")
    move(client_for(qa), t, "REOPENED", "Broken again")
    assert all(a.part_done_at is None for a in t.assignments.all())


def test_removing_the_last_unfinished_assignee_completes_the_ticket(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa, assignees=[dev, dev2])
    move(client_for(dev), t, "IN_PROGRESS")
    move(client_for(dev), t, "READY_FOR_QA")
    res = assign(client_for(qa), t, {"user": dev.id})  # QA drops dev2, who hadn't finished
    assert res.data["status"] == "READY_FOR_QA"


def test_adding_someone_to_a_ready_ticket_reopens_work(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa, assignee=dev)
    move(client_for(dev), t, "IN_PROGRESS")
    move(client_for(dev), t, "READY_FOR_QA")
    res = assign(client_for(qa), t, {"user": dev.id}, {"user": dev2.id, "label": "Backend"})
    assert res.data["status"] == "IN_PROGRESS"


def test_a_developer_cannot_step_off_a_shared_bug(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa, assignees=[dev, dev2])
    move(client_for(dev), t, "IN_PROGRESS")
    res = client_for(dev).post(f"/api/v1/tickets/{t.id}/release/", {"reason": "Not my area"}, format="json")
    assert res.status_code == 403
    assert sorted(a.user_id for a in t.assignments.all()) == sorted([dev.id, dev2.id])


def test_qa_releasing_everyone_returns_ticket_to_pool(client_for, qa, dev, team, make_ticket):
    t = make_ticket(team, qa, assignee=dev)
    move(client_for(dev), t, "IN_PROGRESS")
    res = client_for(qa).post(f"/api/v1/tickets/{t.id}/release/", {"reason": "Reshuffling"}, format="json")
    assert res.data["assignees"] == [] and res.data["status"] == "OPEN"


def test_qa_can_release_one_named_developer(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa, assignees=[dev, dev2])
    res = client_for(qa).post(f"/api/v1/tickets/{t.id}/release/", {"reason": "Reshuffling", "user": dev2.id}, format="json")
    assert who(res.data) == [dev.id]


def test_cannot_pick_up_when_someone_is_already_on_it(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa, assignee=dev)
    assert client_for(dev2).post(f"/api/v1/tickets/{t.id}/pick-up/").status_code == 409


def test_any_assignee_can_ask_for_approval_and_both_are_blocked_meanwhile(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa, assignees=[dev, dev2])
    assert client_for(dev2).post(f"/api/v1/tickets/{t.id}/approvals/", {"kind": "WONT_FIX", "reason": "By design"}, format="json").status_code == 201
    assert move(client_for(dev), t, "IN_PROGRESS").data["error"]["code"] == "approval_pending"


def test_removed_member_comes_off_all_their_tickets_but_others_remain(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa, assignees=[dev, dev2])
    client_for(qa).delete(f"/api/v1/projects/{team.id}/members/{dev.id}/")
    assert [a.user_id for a in t.assignments.all()] == [dev2.id]
