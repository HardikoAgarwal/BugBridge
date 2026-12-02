import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.accounts.models import Role, User

PASSWORD = "Passw0rd!"


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()
    yield
    cache.clear()


def make_user(email, name, role=Role.DEVELOPER, **extra):
    return User.objects.create_user(email=email, password=PASSWORD, full_name=name, role=role, **extra)


@pytest.fixture
def super_admin(db):
    return make_user("root@bb.test", "Sam Super", Role.SUPER_ADMIN)


@pytest.fixture
def qa(db):
    return make_user("qa@bb.test", "Quinn QA", Role.QA)


@pytest.fixture
def dev(db):
    return make_user("dev@bb.test", "Dana Dev", Role.DEVELOPER)


@pytest.fixture
def dev2(db):
    return make_user("dev2@bb.test", "Drew Dev", Role.DEVELOPER)


@pytest.fixture
def client_for():
    def make(user=None):
        client = APIClient()
        if user is not None:
            client.force_authenticate(user)
        return client

    return make


@pytest.fixture
def project(db, dev):
    from apps.projects.models import Project, ProjectMember

    p = Project.objects.create(name="Web App", key="WEB")
    ProjectMember.objects.create(project=p, user=dev)
    return p


@pytest.fixture
def make_ticket(db):
    from apps.tickets import services

    def make(project, reporter, assignee=None, assignees=(), **fields):
        data = {"title": "Login button does nothing", "description": "Clicking it has no effect.", "priority": "HIGH", "severity": "MAJOR", **fields}
        return services.create_ticket(reporter=reporter, project=project, assignees=[assignee, *assignees] if assignee else list(assignees), **data)

    return make


@pytest.fixture
def dev3(db, project):
    from apps.projects.models import ProjectMember

    u = make_user("dev3@bb.test", "Dre Dev", Role.DEVELOPER)
    ProjectMember.objects.create(project=project, user=u)
    return u


@pytest.fixture
def team(project, dev2):
    """dev and dev2 both belong to `project`."""
    from apps.projects.models import ProjectMember

    ProjectMember.objects.get_or_create(project=project, user=dev2)
    return project
