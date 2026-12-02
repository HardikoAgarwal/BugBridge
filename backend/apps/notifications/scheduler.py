"""A tiny in-process timer that runs the reminders every few minutes. One server process is enough for this app; with several, use
`manage.py send_reminders` from cron instead (set REMINDER_INTERVAL_MINUTES=0). Reminders are claimed in the database, so running twice never doubles them."""

import logging
import threading
import time

from django.conf import settings
from django.db import close_old_connections

logger = logging.getLogger(__name__)
_started = False


def _loop(interval_seconds: int) -> None:
    from . import reminders

    while True:
        time.sleep(interval_seconds)
        try:
            close_old_connections()
            reminders.run()
        except Exception:  # noqa: BLE001 - the timer must outlive a bad run
            logger.exception("Reminder run failed")
        finally:
            close_old_connections()


def start() -> None:
    global _started
    minutes = settings.REMINDER_INTERVAL_MINUTES
    if _started or minutes <= 0:
        return
    _started = True
    threading.Thread(target=_loop, args=(minutes * 60,), name="reminders", daemon=True).start()
