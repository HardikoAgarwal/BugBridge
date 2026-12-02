import pytest
from django.test import override_settings

from apps.jobs import runner
from apps.jobs.models import Job, JobStatus

pytestmark = pytest.mark.django_db

CALLS = []


@runner.task("test.ok")
def _ok(value):
    CALLS.append(value)


@runner.task("test.flaky")
def _flaky():
    CALLS.append("flaky")
    raise runner.Retry("later", delay=0)


@runner.task("test.boom")
def _boom():
    raise RuntimeError("kaboom")


@pytest.fixture(autouse=True)
def _reset():
    CALLS.clear()


def test_enqueue_runs_job_eagerly_and_marks_done(django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        job = runner.enqueue("test.ok", value=7)
    job.refresh_from_db()
    assert CALLS == [7]
    assert job.status == JobStatus.DONE


def test_failing_job_is_marked_failed_with_error(django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        job = runner.enqueue("test.boom")
    job.refresh_from_db()
    assert job.status == JobStatus.FAILED
    assert "kaboom" in job.last_error


def test_retry_until_attempts_exhausted(django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        job = runner.enqueue("test.flaky")
    for _ in range(5):
        runner.sweep()
    job.refresh_from_db()
    assert job.status == JobStatus.FAILED
    assert job.attempts == 4
    assert len(CALLS) == 4


def test_unknown_job_name_fails():
    job = Job.objects.create(name="nope")
    runner.run_job(job.pk)
    job.refresh_from_db()
    assert job.status == JobStatus.FAILED


@override_settings(JOBS_EAGER=True)
def test_purge_old_removes_finished_jobs():
    from datetime import timedelta

    from django.utils import timezone

    old = Job.objects.create(name="x", status=JobStatus.DONE)
    Job.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=5))
    fresh = Job.objects.create(name="y", status=JobStatus.DONE)
    assert runner.purge_old(days=3) == 1
    assert Job.objects.filter(pk=fresh.pk).exists()
