from django.db import migrations


def copy_assignees(apps, schema_editor):
    Ticket = apps.get_model("tickets", "Ticket")
    Assignment = apps.get_model("tickets", "TicketAssignment")
    for t in Ticket.objects.exclude(assignee__isnull=True):
        Assignment.objects.get_or_create(ticket=t, user_id=t.assignee_id, defaults={"assigned_at": t.assigned_at or t.created_at})


class Migration(migrations.Migration):
    dependencies = [("tickets", "0002_approvalrequest_attachment_comment_ticketassignment_and_more")]

    operations = [
        migrations.RunPython(copy_assignees, migrations.RunPython.noop),
        migrations.RemoveIndex(model_name="ticket", name="tickets_tic_assigne_294cb9_idx"),
        migrations.RemoveField(model_name="ticket", name="assignee"),
    ]
