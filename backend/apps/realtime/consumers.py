import asyncio

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer

from apps.accounts.models import Role

from . import broadcast
from .groups import QA_GROUP, project_group, user_group


@database_sync_to_async
def _project_ids(user) -> list[int]:
    # Developers only hear about projects they belong to. Projects arrive in Phase 2, so tolerate their absence.
    try:
        from apps.projects.models import ProjectMember
    except ImportError:
        return []
    return list(ProjectMember.objects.filter(user=user).values_list("project_id", flat=True))


class EventsConsumer(AsyncJsonWebsocketConsumer):
    """Connect with ?token=<jwt>. Every user gets a personal group; QA joins the shared QA group; developers join their projects."""

    async def connect(self):
        user = self.scope.get("user")
        if not user or not user.is_authenticated:
            await self.close(code=4401)
            return
        broadcast.register_loop(asyncio.get_running_loop())
        self.groups_joined = [user_group(user.id)]
        if user.role in (Role.QA, Role.SUPER_ADMIN):
            self.groups_joined.append(QA_GROUP)
        else:
            self.groups_joined += [project_group(pid) for pid in await _project_ids(user)]
        for group in self.groups_joined:
            await self.channel_layer.group_add(group, self.channel_name)
        await self.accept()
        await self.send_json({"event": "connected", "role": user.role})

    async def disconnect(self, code):
        for group in getattr(self, "groups_joined", []):
            await self.channel_layer.group_discard(group, self.channel_name)

    async def receive_json(self, content, **kwargs):
        if content.get("type") == "ping":
            await self.send_json({"event": "pong"})

    async def app_event(self, message):
        await self.send_json(message["payload"])
