from django.contrib import admin

from .models import Ticket, TicketActivity

admin.site.register(Ticket)
admin.site.register(TicketActivity)
