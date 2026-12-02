"""Push small "something changed" events to connected clients.

Events are notifications, not data: clients refetch through the REST API, which keeps permission
checks in one place. Events may originate on a request thread (async_to_sync works) or on a job
pool thread; for the latter we hop onto the server's event loop, registered by the consumer.
"""

import asyncio
import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import transaction

logger = logging.getLogger(__name__)

_server_loop: asyncio.AbstractEventLoop | None = None


def register_loop(loop: asyncio.AbstractEventLoop) -> None:
    global _server_loop
    _server_loop = loop


def _send(group: str, payload: dict) -> None:
    layer = get_channel_layer()
    if layer is None:
        return
    message = {"type": "app.event", "payload": payload}
    try:
        if _server_loop is not None and _server_loop.is_running():
            try:
                asyncio.get_running_loop()
                on_server_loop = True
            except RuntimeError:
                on_server_loop = False
            if not on_server_loop:
                asyncio.run_coroutine_threadsafe(layer.group_send(group, message), _server_loop)
                return
        async_to_sync(layer.group_send)(group, message)
    except Exception:  # real-time is best-effort; clients also refetch on focus
        logger.warning("Realtime broadcast to %s failed", group, exc_info=True)


def publish(groups: list[str], payload: dict) -> None:
    """Send `payload` to every group once the surrounding transaction commits."""

    def send():
        for group in dict.fromkeys(groups):
            _send(group, payload)

    transaction.on_commit(send)
