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

## Deploy (free tiers: Neon + Render + Vercel)
Order matters: database, then backend, then frontend, then tell the backend the frontend URL.

1. **Neon (database).** Create a project (note its region, e.g. AWS Singapore `ap-southeast-1`), copy the connection string (`postgresql://...neon.tech/neondb?sslmode=require`). Keep `sslmode=require`.
2. **Render (backend).** New > Blueprint > pick this repo (it reads `render.yaml`). Fill in:
   - `DATABASE_URL` = the Neon string
   - `ADMIN_EMAIL` / `ADMIN_PASSWORD` = your first Super Admin (created on first start only)
   - `CORS_ALLOWED_ORIGINS` and `FRONTEND_URL` = put a placeholder now, set the Vercel URL in step 4
   `SECRET_KEY` is generated for you. Migrations run on every start. Your API URL will be `https://bugbridge-api.onrender.com`.
3. **Vercel (frontend).** Import the repo, set **Root Directory** to `frontend`, add the env var `VITE_API_URL` = the Render URL (no trailing slash), deploy. `vercel.json` makes page refreshes work.
4. **Back on Render:** set `CORS_ALLOWED_ORIGINS` and `FRONTEND_URL` to the Vercel URL (no trailing slash, `https://`), save (it redeploys). Log in with the admin you set.

**Speed tips (they matter a lot):**
- Keep **Render and Neon in the same region** (`render.yaml` uses Singapore to match a Neon `ap-southeast-1` database; if your Neon project is elsewhere, change `region:` to match: `oregon`, `ohio`, `virginia`, `frankfurt` or `singapore`). A database in another region adds ~0.2s to every query.
- `DB_POOL=true` (set in `render.yaml`) keeps database connections open between requests. Without it every request opens a new connection, which costs over a second on a remote database.
- To avoid the ~1 minute wake-up after idle, point a free pinger (e.g. UptimeRobot, 5-minute interval) at `https://<your-api>/health/`.

Free-tier limits to know about:
- **Render sleeps after ~15 minutes idle**; the first request takes ~30-60s to wake it. Slack reminders and the background job runner only run while it's awake.
- **Uploaded attachments are lost on every redeploy/restart** (the free disk is temporary). For real use store them in Supabase (next section).
- Demo data: add `AUTO_SEED_DEMO=true` on Render to load the demo users and bugs on first start. Don't do this for real use (known passwords).

## Attachments on Supabase (free tier, 1 GB)
No code change needed: the backend uses any S3-compatible store when `AWS_STORAGE_BUCKET_NAME` is set.
1. Supabase dashboard > create a project (any region near your Render region).
2. **Storage > New bucket**, name it e.g. `bugbridge-attachments`, keep it **private** (files are served through short-lived signed links, 5 minutes).
3. **Storage > S3 Connection**: copy the **Endpoint** (`https://<project-ref>.storage.supabase.co/storage/v1/s3`) and **Region**, then **New access key** and copy the Access key ID and Secret (shown once).
4. In Render (or `backend/.env` for local) set:
   - `AWS_STORAGE_BUCKET_NAME` = the bucket name
   - `AWS_S3_ENDPOINT_URL` = the endpoint
   - `AWS_S3_REGION_NAME` = the region (e.g. `ap-southeast-1`)
   - `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` = the key pair
   - `AWS_S3_ADDRESSING_STYLE` = `path` (already set in `render.yaml`; Supabase needs it)
5. Redeploy and upload a file on a bug. It appears in the bucket, and the download link is a signed URL.
Keep the secret key only in Render's environment, never in git. Files already uploaded to the local disk are not moved.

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
