#!/usr/bin/env bash
# Single-container entrypoint: migrate, then serve HTTP + WebSockets with Daphne.
# Background jobs (Slack notifications) run on an in-process thread pool and are durable in
# Postgres, so there is no worker process, broker or Redis to run.
set -euo pipefail

export DJANGO_SETTINGS_MODULE="${DJANGO_SETTINGS_MODULE:-config.settings.prod}"

python manage.py migrate --noinput

# First admin for a fresh database (needs ADMIN_EMAIL and ADMIN_PASSWORD; skipped once any user exists).
python manage.py ensure_admin

# Demo data on first start only: seed_demo skips itself once bugs exist. Off by default, so a real
# deployment never gets demo accounts with a known password.
if [ "${AUTO_SEED_DEMO:-false}" = "true" ]; then
  python manage.py seed_demo
fi

exec daphne -b 0.0.0.0 -p "${PORT:-8000}" --proxy-headers config.asgi:application
