"""A developer sees bugs assigned to them and unassigned ones in their projects, and nothing assigned to someone else. QA sees everything."""

import pytest

pytestmark = pytest.mark.django_db


def ids(client, qs=""):
    return {r["id"] for r in client.get(f"/api/v1/tickets/?{qs}").data["results"]}


def test_developer_sees_own_and_unassigned_but_not_others(client_for, qa, dev, dev2, team, make_ticket):
    mine = make_ticket(team, qa, assignee=dev)
    pool = make_ticket(team, qa)
    theirs = make_ticket(team, qa, assignee=dev2)
    shared = make_ticket(team, qa, assignees=[dev, dev2])
    assert ids(client_for(dev)) == {mine.id, pool.id, shared.id}
    assert ids(client_for(dev2)) == {theirs.id, pool.id, shared.id}
    assert ids(client_for(qa)) == {mine.id, pool.id, theirs.id, shared.id}


def test_other_developers_bug_cannot_be_opened_or_touched(client_for, qa, dev, dev2, team, make_ticket):
    theirs = make_ticket(team, qa, assignee=dev2)
    c = client_for(dev)
    assert c.get(f"/api/v1/tickets/{theirs.id}/").status_code == 404
    for sub in ("timeline", "activity", "attachments", "approvals"):
        assert c.get(f"/api/v1/tickets/{theirs.id}/{sub}/").status_code == 404, sub
    assert c.post(f"/api/v1/tickets/{theirs.id}/comments/", {"body": "peek"}, format="json").status_code == 404
    assert c.post(f"/api/v1/tickets/{theirs.id}/status/", {"status": "IN_PROGRESS"}, format="json").status_code == 404


def test_a_bug_disappears_from_the_pool_once_someone_else_takes_it(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa)
    assert t.id in ids(client_for(dev)) and t.id in ids(client_for(dev2))
    client_for(dev2).post(f"/api/v1/tickets/{t.id}/pick-up/")
    assert t.id not in ids(client_for(dev)) and t.id in ids(client_for(dev2))


def test_qa_assigning_away_hides_it_and_returning_it_to_the_pool_shows_it(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa)
    client_for(qa).post(f"/api/v1/tickets/{t.id}/assign/", {"assignees": [{"user": dev2.id}]}, format="json")
    assert t.id not in ids(client_for(dev))
    client_for(qa).post(f"/api/v1/tickets/{t.id}/assign/", {"assignees": []}, format="json")
    assert t.id in ids(client_for(dev))


def test_losing_a_pick_up_race_gets_a_clear_message_not_not_found(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa)
    client_for(dev).post(f"/api/v1/tickets/{t.id}/pick-up/")
    res = client_for(dev2).post(f"/api/v1/tickets/{t.id}/pick-up/")  # they were still looking at the pool
    assert res.status_code == 409 and res.data["error"]["code"] == "already_assigned"


def test_filters_and_search_never_leak_hidden_bugs(client_for, qa, dev, dev2, team, make_ticket):
    theirs = make_ticket(team, qa, assignee=dev2, title="Secret payment bug")
    c = client_for(dev)
    assert theirs.id not in ids(c, "search=Secret")
    assert theirs.id not in ids(c, f"assignee={dev2.id}")
    assert theirs.id not in ids(c, "open=true")
    assert c.get("/api/v1/tickets/?assignee=unassigned").data["count"] == 0


def test_duplicate_of_cannot_point_at_a_hidden_bug(client_for, qa, dev, dev2, team, make_ticket):
    mine = make_ticket(team, qa, assignee=dev)
    hidden = make_ticket(team, qa, assignee=dev2)
    res = client_for(dev).post(f"/api/v1/tickets/{mine.id}/approvals/", {"kind": "DUPLICATE", "reason": "same", "duplicate_of": hidden.id}, format="json")
    assert res.status_code == 400


def test_search_by_bug_key_and_text_respects_visibility(client_for, qa, dev, dev2, team, make_ticket):
    mine = make_ticket(team, qa, assignee=dev, title="Cart total wrong")
    hidden = make_ticket(team, qa, assignee=dev2, title="Cart badge wrong")
    c = client_for(dev)
    assert ids(c, f"search={mine.key}") == {mine.id}
    assert ids(c, f"search={mine.key.lower()}") == {mine.id}
    assert ids(c, f"search={hidden.key}") == set()          # a key doesn't reveal a bug that isn't theirs
    assert ids(c, "search=cart") == {mine.id}
    assert ids(client_for(qa), "search=WEB-999") == set()
