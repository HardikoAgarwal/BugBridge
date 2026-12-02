import random
from datetime import timedelta

from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.projects.models import Project, ProjectMember
from apps.tickets import services
from apps.tickets.models import ApprovalRequest, Ticket, TicketActivity, TicketAssignment

# (project key, title, priority, severity, [(developer, label)], outcome, age in days)
BUGS = [
    ("WEB", "Login button does nothing on Safari", "HIGH", "MAJOR", [("maya", "Frontend")], "progress", 2),
    ("WEB", "Checkout returns 500 for saved cards", "CRITICAL", "BLOCKER", [("maya", "Frontend"), ("raj", "Backend")], "half_ready", 3),
    ("WEB", "Invoice PDF shows wrong total", "CRITICAL", "BLOCKER", [], "open", 1),
    ("WEB", "Tooltip clipped on small screens", "LOW", "MINOR", [], "open", 4),
    ("WEB", "Search ignores accents", "MEDIUM", "MAJOR", [("maya", "")], "ready", 5),
    ("WEB", "Password reset email has broken link", "HIGH", "MAJOR", [("raj", "")], "closed", 21),
    ("WEB", "Profile photo upload hangs", "MEDIUM", "MAJOR", [("maya", "")], "closed", 18),
    ("WEB", "Dark mode flashes white on load", "LOW", "MINOR", [("raj", "")], "reopened", 12),
    ("WEB", "Export CSV drops last row", "MEDIUM", "MAJOR", [("raj", "")], "closed", 9),
    ("WEB", "Typo on pricing page", "LOW", "MINOR", [("maya", "")], "wontfix", 14),
    ("MOB", "App crashes when opening settings", "CRITICAL", "BLOCKER", [("lena", "")], "progress", 1),
    ("MOB", "Push notification text truncated", "MEDIUM", "MINOR", [], "open", 2),
    ("MOB", "Biometric login loops on Android 14", "HIGH", "MAJOR", [("lena", "Android"), ("raj", "API")], "closed", 16),
    ("MOB", "Offline banner never clears", "MEDIUM", "MAJOR", [("lena", "")], "closed", 7),
]


class Command(BaseCommand):
    help = "Create a demo workspace: projects, developers, bugs in every state, comments and history. Use --reset to start over."

    def add_arguments(self, parser):
        parser.add_argument("--reset", action="store_true", help="Delete existing projects and tickets first.")

    @transaction.atomic
    def handle(self, *args, **options):
        call_command("seed_users")
        if options["reset"]:
            Ticket.objects.all().delete()
            Project.objects.all().delete()
        if Ticket.objects.exists():
            self.stdout.write("Tickets already exist; run with --reset to rebuild the demo data.")
            return

        users = {n: User.objects.get(email=f"{n}@bugbridge.test") for n in ("qa", "maya", "raj", "lena")}
        web, _ = Project.objects.get_or_create(key="WEB", defaults={"name": "Web App", "description": "Customer-facing web app"})
        mob, _ = Project.objects.get_or_create(key="MOB", defaults={"name": "Mobile App", "description": "iOS and Android clients"})
        projects = {"WEB": web, "MOB": mob}
        for project, devs in ((web, ("maya", "raj")), (mob, ("raj", "lena"))):
            for dev in devs:
                ProjectMember.objects.get_or_create(project=project, user=users[dev])

        rng = random.Random(7)
        qa = users["qa"]
        for key, title, priority, severity, owners, outcome, age in BUGS:
            entries = [(users[n], label) for n, label in owners]
            ticket = services.create_ticket(
                reporter=qa, project=projects[key], assignees=entries, title=title, priority=priority, severity=severity,
                description=f"{title}. Reported during QA of the latest build.", environment="PROD",
                steps_to_reproduce="1. Open the app\n2. Follow the flow\n3. Observe the problem", expected_result="It works.", actual_result="It doesn't.",
            )
            self._advance(ticket, outcome, [u for u, _ in entries], qa)
            self._backdate(ticket, age, rng)
        self._comment_threads(users)
        self.stdout.write(self.style.SUCCESS("Demo projects, bugs and history created."))

    def _advance(self, ticket, outcome, devs, qa):
        def move(user, to, reason=""):
            services.change_status(ticket.pk, to=to, actor=user, reason=reason)

        if outcome == "open":
            return
        move(devs[0], "IN_PROGRESS")  # starting it once is enough for everyone on the ticket
        if outcome == "progress":
            return
        if outcome == "half_ready":
            move(devs[0], "READY_FOR_QA")
            return
        if outcome == "wontfix":
            approval = services.request_approval(ticket.pk, actor=devs[0], kind="WONT_FIX", reason="Marketing copy, intended wording.")
            services.decide_approval(ticket.pk, approval.pk, actor=qa, approve=True)
            return
        for d in devs:
            move(d, "READY_FOR_QA")
        if outcome == "ready":
            return
        if outcome == "reopened":
            move(qa, "REOPENED", "Still flashes on the settings page.")
            return
        move(qa, "CLOSED")

    def _backdate(self, ticket, age_days, rng):
        """Spread milestones realistically over the past `age_days` so analytics have something to show."""
        ticket.refresh_from_db()
        base = timezone.now() - timedelta(days=age_days, hours=rng.randint(0, 8))
        pickup = timedelta(hours=rng.randint(1, 10))
        work = timedelta(hours=rng.randint(4, 30))
        fields = {"created_at": base}
        if ticket.first_assigned_at:
            fields["first_assigned_at"] = fields["assigned_at"] = base + pickup
        if ticket.first_started_at:
            fields["first_started_at"] = base + pickup + timedelta(hours=1)
        if ticket.ready_for_qa_at:
            fields["ready_for_qa_at"] = base + pickup + work
        if ticket.verified_at:
            fields["verified_at"] = base + pickup + work + timedelta(hours=rng.randint(1, 6))
        if ticket.closed_at:
            fields["closed_at"] = fields.get("verified_at", base + pickup + work) + timedelta(hours=rng.randint(1, 4))
        Ticket.objects.filter(pk=ticket.pk).update(**fields)
        for a in TicketAssignment.objects.filter(ticket=ticket):
            a.assigned_at = base + pickup
            a.part_done_at = (base + pickup + work + timedelta(hours=rng.randint(-2, 2))) if a.part_done_at else None
            a.save(update_fields=["assigned_at", "part_done_at"])
        ApprovalRequest.objects.filter(ticket=ticket).update(created_at=base + pickup + work, decided_at=base + pickup + work + timedelta(hours=2))
        TicketActivity.objects.filter(ticket=ticket, kind="CREATED").update(created_at=base)

    def _comment_threads(self, users):
        for title, lines in (
            ("Checkout returns 500 for saved cards", [("qa", "Happens on every saved card, not new ones."), ("raj", "Backend: token vault times out. Fixing."), ("maya", "Frontend part done, waiting on the API fix.")]),
            ("Login button does nothing on Safari", [("qa", "Only Safari 17, Chrome is fine."), ("maya", "Reproduced. It's a missing polyfill.")]),
        ):
            ticket = Ticket.objects.get(title=title)
            for who, body in lines:
                services.add_comment(ticket.pk, author=users[who], body=body)
