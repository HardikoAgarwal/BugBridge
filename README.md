# BugBridge

Internal bug tracking between QA and developers. QA reports bugs and assigns them (or leaves them
unassigned in a project); developers see the tickets in their projects, pick one up, change its
status, chat on it and ask for approval; QA tracks progress and analyses how long each developer
takes to fix things. Each project can post to its own Slack channel and @mention the assignee.

Built from the Django + DRF + Channels / React + TypeScript + Tailwind stack of Bookleaf-Portal,
reduced to a single-company internal tool (no workspaces, no AI, no public sign-up).

## Roles
| Role | Can |
|---|---|
| **Super Admin** | Manage users, projects and memberships; everything QA can do |
| **QA Admin** | Create / assign / unassign tickets, verify or reopen fixes, see all analytics |
| **Developer** | See tickets in their projects, pick up unassigned ones, update status, comment |

## How it works
**Workflow (developer proposes, QA approves).** Open → In progress → Ready for QA → Verified → Closed.
QA can reopen a fix with a reason (counted in the reopen rate). A developer cannot close, verify or
skip steps; for *Won't fix*, *Duplicate* and *Needs info* they send QA an approval request and nothing
changes until QA approves. QA's own status changes overtake a pending request.

**Pick-up.** A ticket in a project can be left unassigned. Any developer on that project can pick it
up (a second person trying gets a clear "already has an assignee"). A developer can release their
ticket back with a required reason; QA can always reassign.

**Several developers on one ticket.** QA can assign a ticket to more than one developer and label each
part (Frontend, Backend…). Each marks *their own part ready*; the ticket moves to Ready for QA only
when every assignee has. A reopen resets everyone's part. One person can release without affecting
the others.

**Slack.** Each project has a `slack_channel_id`. New bugs post to that channel; later updates reply
in the ticket's thread; assignments, reopens and approval decisions @-tag the people involved
(per-user Slack ID on the profile, with an opt-out; missing IDs are looked up by email when a bot
token is set). Without `SLACK_BOT_TOKEN` messages are logged to the server console instead, so the
demo works offline. Use **Projects → send test message** to check a channel.

**Analytics.** Pick-up time = report → first assignment. Time to ready = assignment → that
developer's "my part is ready". End to end = report → closed. Reopen rate = tickets reopened ÷
tickets sent to QA. Each timing is counted in the period where it *finished*. Developers sharing a
ticket are each credited. Developers only see their own numbers.

### Setting up Slack
1. Create a Slack app, add bot scopes `chat:write` and `users:read.email`, install it to the workspace.
2. Put the bot token in `backend/.env` as `SLACK_BOT_TOKEN=xoxb-...` (and `FRONTEND_URL` for ticket links).
3. In each Slack channel run `/invite @YourBot`, then paste the channel ID (`C0123…`) into the project.
4. Click the send icon next to the project to confirm.

## Status
All planned phases are built: foundation and auth, projects and tickets, workflow and approvals,
ticket detail with chat and attachments, Slack, analytics, demo data. Not built yet: hosting
(local demo only for now) and email notifications (Slack only by design).

## Quick start (after cloning)
**Option A, Docker (backend and database in one command).** Needs Docker Desktop.
```bash
git clone git@github.com:HardikoAgarwal/BugBridge.git && cd BugBridge
docker compose up --build        # Postgres + API on http://localhost:8000, demo data loaded on first start
cd frontend && cp .env.example .env.local && npm install && npm run dev   # http://localhost:5173
```
**Option B, no Docker.** Needs Python 3.12, Node 20+, Postgres 15+; the steps are under *Run locally* below.

Log in at http://localhost:5173 with `qa@bugbridge.test` / `Passw0rd!` (also `admin@`, `maya@`, `raj@`, `lena@`).
Demo data loads only when `AUTO_SEED_DEMO=true` (set in `docker-compose.yml`, off by default) and only if there are no bugs yet.

## Run locally
Requirements: Python 3.12, Node 20+, Postgres 15+.
```bash
createdb bugbridge
cd backend
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements.txt
cp .env.example .env
.venv/bin/python manage.py migrate
.venv/bin/python manage.py seed_demo           # demo users, 2 projects, 14 bugs with history. Add --reset to rebuild
# users: admin@ / qa@ / maya@ / raj@ / lena@bugbridge.test, password Passw0rd!
.venv/bin/daphne -b 127.0.0.1 -p 8000 config.asgi:application
```
```bash
cd frontend && cp .env.example .env.local && npm install && npm run dev   # http://localhost:5173
```
API docs: http://localhost:8000/api/docs/

## Tests
```bash
cd backend && DJANGO_SETTINGS_MODULE=config.settings.test .venv/bin/pytest -q tests
cd frontend && npm run build && npm run lint
```

## Layout
- `backend/apps/accounts` users, roles, auth, user management, seed commands
- `backend/apps/projects` projects and memberships
- `backend/apps/tickets` tickets, workflow, approvals, comments, attachments (`services.py` holds the rules)
- `backend/apps/notifications` Slack client and message tasks
- `backend/apps/analytics` per-developer, per-project and team metrics
- `backend/apps/jobs` durable in-process job runner (used for Slack delivery)
- `backend/apps/realtime` websocket events
- `backend/common` permissions, error envelope, pagination
- `frontend/src` React app (`components/ui` + `components/ds` design system, `features/*`, `layouts`)
