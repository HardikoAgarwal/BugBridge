import pytest

from apps.projects.models import ProjectMember
from apps.tickets import services
from apps.tickets.models import Ticket, TicketActivity

pytestmark = pytest.mark.django_db

BODY = {"title": "Crash on save", "description": "App crashes.", "priority": "CRITICAL", "severity": "BLOCKER"}


def who(data):
    """User ids on a ticket payload."""
    return [a["user"]["id"] for a in data["assignees"]]


def post(client, project, **extra):
    if "assignee" in extra:  # shorthand used throughout these tests
        extra["assignees"] = [{"user": extra.pop("assignee")}]
    return client.post("/api/v1/tickets/", {"project": project.id, **BODY, **extra}, format="json")


# ---- creation ---------------------------------------------------------------------------------

def test_qa_creates_unassigned_ticket_with_project_numbering(client_for, qa, project):
    c = client_for(qa)
    first, second = post(c, project), post(c, project)
    assert first.status_code == 201 and second.status_code == 201
    assert (first.data["key"], second.data["key"]) == ("WEB-1", "WEB-2")
    assert first.data["status"] == "OPEN" and first.data["assignees"] == []
    assert first.data["reporter"]["id"] == qa.id
    assert TicketActivity.objects.filter(ticket_id=first.data["id"], kind="CREATED").exists()


def test_numbering_is_per_project(client_for, qa, project):
    from apps.projects.models import Project

    other = Project.objects.create(name="API", key="API")
    c = client_for(qa)
    post(c, project)
    assert post(c, other).data["key"] == "API-1"


def test_create_with_assignee_records_milestones(client_for, qa, dev, project):
    res = post(client_for(qa), project, assignee=dev.id)
    assert res.status_code == 201
    assert who(res.data) == [dev.id]
    assert res.data["first_assigned_at"] and res.data["assigned_at"]
    assert TicketActivity.objects.filter(ticket_id=res.data["id"], kind="ASSIGNED").exists()


def test_cannot_assign_to_non_member_or_non_developer(client_for, qa, dev2, project):
    c = client_for(qa)
    assert post(c, project, assignee=dev2.id).status_code == 400
    assert post(c, project, assignee=qa.id).status_code == 400
    assert Ticket.objects.count() == 0  # nothing half-created


def test_priority_and_severity_required(client_for, qa, project):
    c = client_for(qa)
    for missing in ("priority", "severity", "title", "description"):
        body = {"project": project.id, **BODY}
        body.pop(missing)
        assert c.post("/api/v1/tickets/", body, format="json").status_code == 400, missing
    assert c.post("/api/v1/tickets/", BODY, format="json").status_code == 400  # no project
    assert post(c, project, title="   ").status_code == 400
    assert post(c, project, priority="URGENT").status_code == 400


def test_developer_cannot_create(client_for, dev, project):
    assert post(client_for(dev), project).status_code == 403


def test_archived_project_rejects_new_tickets(client_for, qa, project):
    project.is_archived = True
    project.save()
    res = post(client_for(qa), project)
    assert res.status_code == 409 and res.data["error"]["code"] == "project_archived"


def test_super_admin_counts_as_qa(client_for, super_admin, project):
    assert post(client_for(super_admin), project).status_code == 201


# ---- visibility & filtering -------------------------------------------------------------------

def test_developer_sees_only_member_project_tickets(client_for, qa, dev, dev2, project, make_ticket):
    from apps.projects.models import Project

    other = Project.objects.create(name="Hidden", key="HID")
    visible, hidden = make_ticket(project, qa), make_ticket(other, qa)
    rows = client_for(dev).get("/api/v1/tickets/").data["results"]
    assert [r["id"] for r in rows] == [visible.id]
    assert client_for(dev).get(f"/api/v1/tickets/{hidden.id}/").status_code == 404
    assert client_for(dev2).get("/api/v1/tickets/").data["results"] == []
    assert len(client_for(qa).get("/api/v1/tickets/").data["results"]) == 2


def test_filters(client_for, qa, dev, project, make_ticket):
    mine = make_ticket(project, qa, assignee=dev, priority="LOW")
    pool = make_ticket(project, qa, priority="CRITICAL")
    done = make_ticket(project, qa)
    Ticket.objects.filter(pk=done.pk).update(status="CLOSED")
    c = client_for(dev)

    def ids(qs):
        return {r["id"] for r in c.get(f"/api/v1/tickets/?{qs}").data["results"]}

    assert ids("assignee=me") == {mine.id}
    assert ids("assignee=unassigned") == {pool.id, done.id}
    assert ids("assignee=unassigned&open=true") == {pool.id}
    assert ids("open=false") == {done.id}
    assert ids("priority=CRITICAL,LOW") == {mine.id, pool.id}
    assert ids(f"project={project.id}&status=CLOSED") == {done.id}
    assert ids("assignee=abc") == set()
    assert ids("search=crash") == set()


# ---- editing ----------------------------------------------------------------------------------

def test_qa_edits_fields_but_not_project_or_assignee(client_for, qa, dev, project, make_ticket):
    from apps.projects.models import Project

    other = Project.objects.create(name="Other", key="OTH")
    t = make_ticket(project, qa)
    res = client_for(qa).patch(f"/api/v1/tickets/{t.id}/", {"priority": "LOW", "assignees": [{"user": dev.id}], "project": other.id}, format="json")
    assert res.status_code == 200
    assert res.data["priority"] == "LOW" and res.data["assignees"] == [] and res.data["project"]["id"] == project.id
    assert TicketActivity.objects.filter(ticket=t, kind="EDITED", data__fields=["priority"]).exists()


def test_developer_cannot_edit(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa)
    assert client_for(dev).patch(f"/api/v1/tickets/{t.id}/", {"title": "x"}, format="json").status_code == 403


def test_noop_edit_logs_nothing(client_for, qa, project, make_ticket):
    t = make_ticket(project, qa)
    client_for(qa).patch(f"/api/v1/tickets/{t.id}/", {"priority": t.priority}, format="json")
    assert not TicketActivity.objects.filter(ticket=t, kind="EDITED").exists()


def test_no_delete(client_for, qa, project, make_ticket):
    t = make_ticket(project, qa)
    assert client_for(qa).delete(f"/api/v1/tickets/{t.id}/").status_code == 405


# ---- assign / pick up / release ---------------------------------------------------------------

def test_qa_assign_reassign_unassign(client_for, qa, dev, dev2, project, make_ticket):
    ProjectMember.objects.create(project=project, user=dev2)
    t = make_ticket(project, qa)
    c = client_for(qa)
    def set_to(*devs):
        return c.post(f"/api/v1/tickets/{t.id}/assign/", {"assignees": [{"user": d.id} for d in devs]}, format="json")

    assert who(set_to(dev).data) == [dev.id]
    assert who(set_to(dev2).data) == [dev2.id]
    assert set_to().data["assignees"] == []
    t.refresh_from_db()
    assert t.first_assigned_at is not None  # first pick-up time is never overwritten
    kinds = list(t.activity.values_list("kind", flat=True))
    assert kinds == ["CREATED", "ASSIGNED", "ASSIGNED", "UNASSIGNED"]


def test_assign_requires_qa_and_membership(client_for, qa, dev, dev2, project, make_ticket):
    t = make_ticket(project, qa)
    assert client_for(dev).post(f"/api/v1/tickets/{t.id}/assign/", {"assignees": [{"user": dev.id}]}, format="json").status_code == 403
    assert client_for(qa).post(f"/api/v1/tickets/{t.id}/assign/", {"assignees": [{"user": dev2.id}]}, format="json").status_code == 400


def test_reassign_same_person_is_noop(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    client_for(qa).post(f"/api/v1/tickets/{t.id}/assign/", {"assignees": [{"user": dev.id}]}, format="json")
    assert t.activity.filter(kind="ASSIGNED").count() == 1


def test_developer_picks_up_unassigned_ticket(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa)
    res = client_for(dev).post(f"/api/v1/tickets/{t.id}/pick-up/")
    assert res.status_code == 200 and who(res.data) == [dev.id]
    assert t.activity.filter(kind="PICKED_UP", actor=dev).exists()


def test_cannot_pick_up_taken_ticket(client_for, qa, dev, dev2, project, make_ticket):
    ProjectMember.objects.create(project=project, user=dev2)
    t = make_ticket(project, qa, assignee=dev)
    res = client_for(dev2).post(f"/api/v1/tickets/{t.id}/pick-up/")
    assert res.status_code == 409 and res.data["error"]["code"] == "already_assigned"
    t.refresh_from_db()
    assert [a.user_id for a in t.assignments.all()] == [dev.id]


def test_cannot_pick_up_outside_project_or_as_qa(client_for, qa, dev2, project, make_ticket):
    t = make_ticket(project, qa)
    assert client_for(dev2).post(f"/api/v1/tickets/{t.id}/pick-up/").status_code == 404
    assert client_for(qa).post(f"/api/v1/tickets/{t.id}/pick-up/").status_code == 403


def test_cannot_pick_up_closed_ticket(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa)
    Ticket.objects.filter(pk=t.pk).update(status="WONT_FIX")
    res = client_for(dev).post(f"/api/v1/tickets/{t.id}/pick-up/")
    assert res.status_code == 409 and res.data["error"]["code"] == "ticket_closed"


def test_qa_release_requires_reason_and_returns_to_pool(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    Ticket.objects.filter(pk=t.pk).update(status="IN_PROGRESS")
    c = client_for(qa)
    assert c.post(f"/api/v1/tickets/{t.id}/release/", {"reason": "  "}, format="json").status_code == 400
    res = c.post(f"/api/v1/tickets/{t.id}/release/", {"reason": "Reprioritised"}, format="json")
    assert res.status_code == 200
    assert res.data["assignees"] == [] and res.data["status"] == "OPEN"
    entry = t.activity.get(kind="RELEASED")
    assert entry.data["reason"] == "Reprioritised" and entry.actor_id == qa.id


def test_developers_cannot_release_even_their_own_ticket(client_for, qa, dev, dev2, team, make_ticket):
    t = make_ticket(team, qa)
    assert client_for(dev).post(f"/api/v1/tickets/{t.id}/pick-up/").status_code == 200  # picked up by themselves...
    for who in (dev, dev2):
        res = client_for(who).post(f"/api/v1/tickets/{t.id}/release/", {"reason": "Not for me"}, format="json")
        assert res.status_code == 403, who
    assert [a.user_id for a in t.assignments.all()] == [dev.id]  # ...and still theirs: only QA can move them
    assert not t.activity.filter(kind="RELEASED").exists()


def test_qa_release_rules(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    Ticket.objects.filter(pk=t.pk).update(status="READY_FOR_QA")
    # QA can pull it back at any stage.
    assert client_for(qa).post(f"/api/v1/tickets/{t.id}/release/", {"reason": "Reviewing"}, format="json").status_code == 200
    # Releasing an unassigned ticket is a conflict, not a silent success.
    assert client_for(qa).post(f"/api/v1/tickets/{t.id}/release/", {"reason": "again"}, format="json").status_code == 409


def test_second_pick_up_loses(qa, dev, dev2, project, make_ticket):
    """Whoever takes the row lock second sees the first assignee and is refused (sequential stand-in for a true race)."""
    ProjectMember.objects.create(project=project, user=dev2)
    t = make_ticket(project, qa)
    services.pick_up(t.pk, user=dev)
    with pytest.raises(Exception) as exc:
        services.pick_up(t.pk, user=dev2)
    assert getattr(exc.value, "default_code", "") == "conflict" or "already" in str(exc.value)
    t.refresh_from_db()
    assert [a.user_id for a in t.assignments.all()] == [dev.id]


def test_activity_feed_endpoint(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa, assignee=dev)
    rows = client_for(dev).get(f"/api/v1/tickets/{t.id}/activity/").data
    assert [r["kind"] for r in rows] == ["CREATED", "ASSIGNED"]
    assert rows[0]["actor"]["id"] == qa.id


def test_picking_up_logs_a_single_entry(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa)
    client_for(dev).post(f"/api/v1/tickets/{t.id}/pick-up/")
    assert list(t.activity.values_list("kind", flat=True)) == ["CREATED", "PICKED_UP"]


def test_starting_work_on_a_pool_ticket_logs_pick_up_and_status_only(client_for, qa, dev, project, make_ticket):
    t = make_ticket(project, qa)
    client_for(dev).post(f"/api/v1/tickets/{t.id}/status/", {"status": "IN_PROGRESS"}, format="json")
    assert list(t.activity.values_list("kind", flat=True)) == ["CREATED", "PICKED_UP", "STATUS_CHANGED"]
