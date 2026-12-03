# Changelog

## Unreleased
### Faster on the hosted setup
- A live smoke test showed every API call taking 1.7-8s: Render (US West) and Neon (Singapore) were in different regions (~0.2s per query), and under ASGI Django opened a new database connection on every request (~1.2s each, `CONN_MAX_AGE` has no effect there).
- `DB_POOL=true` now uses a small psycopg connection pool (`psycopg[pool]`, max `DB_POOL_MAX`, default 5; off by default, so local dev and tests are unchanged). Locally a ticket list went from a new connection per request to ~0.03s.
- `render.yaml`: `region: singapore` (matches the Neon database) and `DB_POOL=true`. README has speed tips and the keep-awake ping.

### Supabase for attachments
- `render.yaml` lists the S3 variables (bucket, endpoint, region, keys, path-style) and the README has an "Attachments on Supabase" guide. The storage code already supported S3-compatible stores, so no backend change.

### Copy link, no barcode, simpler list tabs
- The barcode is gone from the right-hand panel of bug cards and of the bug detail header. A link button now sits next to the bug key in both places and copies the full link to the bug (`<site>/tickets/<id>`); on the card it doesn't open the bug.
- More room on the card's right panel (between the bug key and the owner box), a bigger gap between bugs in the list, and **Pick up** (developers) / **Assign** (QA) as a full-width highlighted button inside the owner box for unassigned bugs. Assigned bugs keep a small *Change* button for QA.
- **Needs attention tab (QA and super admin):** a QA inbox on the Tickets page with the open bugs that are *ready for QA review* or have a developer's question / request (won't fix, duplicate, etc.) *waiting for an answer*. Backend filter `GET /tickets/?needs_attention=true`; 1 new test.
- **Pick up asks first**: a confirmation dialog ("Pick up this bug?") opens from both the list card and the bug detail page before the bug is assigned to you.
- Developers' list tabs are now **Open / Unassigned / Closed**, the same as QA (developers only see their own and unassigned bugs, so "Mine" and "All open" were the same list). Open is the default.

### Ticket list: project tag in the corner
- The project tag (key + name) moved from the top-left of each bug card to the top-right corner of the card's main part, flush against the corner (only its bottom-left is rounded) and positioned absolutely so it adds no height. On phones it stays above the title. The hanging "Yours / Up for grabs / Ready for your review" tabs were removed (the status, owner box and Assign / Pick up button already say it).

### Deploy on free hosting
- `render.yaml` (Render blueprint for the API), `frontend/vercel.json` (SPA rewrite), and a README "Deploy" guide for Neon + Render + Vercel.
- `manage.py ensure_admin`: on start, creates the first Super Admin from `ADMIN_EMAIL` / `ADMIN_PASSWORD` when the database has no users (Render's free plan has no shell).

### Demo data on first start
- `start.sh` runs `seed_demo` when `AUTO_SEED_DEMO=true` (set in `docker-compose.yml`, off by default). `seed_demo` skips itself once bugs exist, so restarts don't duplicate anything. README has a clone-and-run quick start.

### Targets, Settings and a more useful developer view
- **Settings page** (`/settings`, QA and super admin): hours allowed per priority to pick a bug up and to hand it to QA (in working time, with "≈ N working days" hints), and two Slack reminders. Stored in the database (`apps/preferences`, `GET/PATCH /api/v1/settings/`); the old server config now only seeds the defaults. Validation: all four priorities, 0.25-1000 hours, and a more urgent priority can't get more time than a less urgent one.
- **Reminders** (`apps/notifications/reminders.py`): a Slack message when a bug passes its hand-to-QA target (tags the developer) and when a bug has had no owner for N hours. Each goes out once per round (cleared on reopen / on assignment), skips archived projects and bugs waiting on QA. An in-process timer runs it every `REMINDER_INTERVAL_MINUTES` (default 15, 0 = off); `manage.py send_reminders` does the same from cron.
- **Developer analytics against targets:** on-time rate, how late late ones are, overdue-right-now with the list of bugs, per-developer scorecard, and everything coloured green (on target), amber (up to 25% over) or red (over). KPI cards, a time-to-ready-vs-target chart with a target tick, an open-work chart with the overdue part in red, and the same on a developer's own analytics page.
- Tests: 196 backend tests.

### Ticket list filters
- The Tickets page has search (title, or a bug key like WEB-12) and a project filter, in the same row as the Mine / Unassigned / All open / Closed switch, with a *Clear* button when either is set. Works for developers and QA, and only ever searches bugs the person can see. (Status and priority filters were tried and removed.)

### Developers only see their own and unassigned bugs
- A developer sees the bugs assigned to them (alone or shared) and the unassigned ones in their projects, and nothing assigned to someone else: not in lists, search, filters, the bug page, comments, files or the timeline (404). QA still sees everything. Losing a pick-up race still gets the clear "already has an assignee" message. Duplicate requests can only point at bugs the developer can see.
- Tests: 206 backend tests.

### Small fixes
- Picking a bug up (or starting work on an unassigned one) logs one timeline entry, "picked this up", instead of that plus "assigned".
- Project dialog is wider and roomier, with the Slack explanatory text removed (saved secrets show as a placeholder). The targets strip is gone from the Developers analytics tab.

### Developers can't release bugs
- Releasing a bug (stepping off it) is QA-only: developers no longer have a Release button on the list or the bug page, and the API refuses it (403) even for a bug they picked up themselves. If they can't continue they use *Ask QA*, and QA reassigns. QA takes people off from the Assign dialog.

### Settings as sidebar tabs
- The "times count working hours only" line is gone from the analytics pages (the working window is still applied to every duration).
- Settings is the last item of the sidebar menu (after Team for super admins) and, as in Bookleaf, lists its tabs under it (*Targets & reminders* at `/settings/targets`, *Manage projects* at `/settings/projects`); each tab is its own page. The pill switch inside the page is gone and `/settings` redirects to the first tab.

### Settings tidy-up
- Projects moved into Settings as **Manage projects** (`/settings/projects`; `/projects` redirects); Settings has a pill switch between *Targets & reminders* and *Manage projects*, and the sidebar no longer has a Projects item.
- Reminder rows: switches line up in one column and the "remind after N hours" input sits under its description. More space between target rows.
- Developer scorecard heading no longer sits under the sticky table header.

### UI pass 8
- **Working-hours analytics:** durations (time to pick up, time to ready, report to closed) only count working time: 10:00-19:00, Monday to Friday, in `WORK_TIMEZONE` (default Asia/Kolkata). Configurable with `WORK_START_HOUR`, `WORK_END_HOUR`, `WORK_DAYS`, `WORK_TIMEZONE`. The analytics pages say so; hours show as plain hours. Removed the "Report to closed" graph; "Open by priority" is narrower.
- **Slack:** people are tagged by their Slack profile name (no more member IDs; a bot token resolves the name to an ID, otherwise `@name` is written). Each project connects either by channel webhook, or by channel ID plus bot token; secrets are write-only (only a short tail is shown) and a test message works for both.
- **Profile:** one centred card; the tag-me switch is gone; Change password is a button under the profile header that opens a dialog. Menu item is just "Profile".
- Ticket header no longer shows "Reported by"; analytics Bugs/Developers use the pill switch; every icon-only action has a tooltip; the sidebar no longer shows a live-updates indicator.
- Tests: 172 backend tests.

### UI pass 7
- Report/edit bug: the fixed bottom bar is gone; Cancel and Report bug / Save changes sit in normal flow below the form.

### UI pass 6
- Verifying is closing: QA's action on a bug that is ready is one step, "Verify & close", behind a confirmation popup (also from the Status dropdown). Closing a ready fix stamps `verified_at`; there is no separate Verified step any more (the status stays for old data). Slack says "verified the fix and closed this bug".
- Files can be removed. On the bug page QA can remove any file and others the ones they added (`DELETE /tickets/:id/attachments/:file/`, confirmed, logged on the timeline as "removed …"). Files picked in the report form have a visible Remove button before saving.
- Details section headings are larger and bolder, each with a small icon.
- Tests: 141 backend tests.

### UI pass 5
- Details tab: no separator lines between fields; sections are spaced, headings are small and quiet, text is larger.
- Create and edit go back to one plain page: a single centred column of fields (title, description, project/priority/severity, files, steps, expected/actual, environment/build, who works on it) with no ticket card and no side panel. Replaces the "ticket-shaped" editor from pass 4.

### UI pass 4
- Create and edit are now the ticket page itself: the same ticket card (state tab, stub with reference and barcode that tints with the priority you pick) with every field editable in place, then the details written below. Only what exists once a bug is reported (status, timeline, discussion) is left out. `/tickets/new` and `/tickets/:id/edit`.
- Details tab is no longer a table: description at full width, files straight after it as a thumbnail gallery with an "Add files" tile, then steps, then expected beside actual. The context panel was removed (project, reporter, environment, build and owners are in the header).
- Header: the More menu is gone. QA gets an "Edit details" button; developers get Ask QA and Release buttons inline. Status moves are in the Status dropdown.
- Shared `FileGrid` for files everywhere; removed the "Screenshots and files / Optional" captions.

### UI pass 3
- Bug page: Details / Discussion as a large pill switch. Details is now plain labelled rows (Report, Context, Requests to QA) instead of many cards, with a Files panel that has a drag-and-drop upload area. Discussion's message box is as wide as the conversation and no longer has an Attach button (files go on Details).
- Report a bug: one main panel (What happened, Screenshots and files, How to reproduce) and one narrow Details panel; upload sits above How to reproduce; priority and severity are colour-tinted dropdowns with hints in the open list. Shared `UploadZone`.

### UI pass 2
- Ticket list: attention tabs no longer overlap the previous card; wider page; big project tag; Assign / Pick up / Release live in the owner area; no Edit button (edit from the bug's More menu).
- KPI cards as in Bookleaf (big figure, vs-previous-period pill, sparkline or detail strip) on the dashboard and analytics. Analytics API now returns `previous` (the period before) and, for developers, a team summary and hand-off trend.
- Analytics split into Bugs and Developers tabs, each with its own KPIs and charts (adds open-work-by-developer). Dashboard restyled with list cards.
- Bug page: big Details tab on the left (what was reported, steps with expected next to actual, where, people with part status, QA requests, files), Discussion as a second tab, and a collapsible Timeline panel on the right (remembered).
- Collapsible sidebar like Bookleaf's dock: icon rail that opens on hover, pin tab on its edge, remembered; pages use the full width.

### UI pass: Bookleaf look
- Ticket page rebuilt in Bookleaf's style: the bug as a perforated "ticket" card with a hanging state tab, barcode stub (project, reporter,
  environment), status/priority/severity/owner as colour-tinted dropdown fields, a quoted "what's wrong" line, chat-bubble conversation with event
  rows and day dividers, a composer, and a side panel with Details and a stepper Timeline. Actions collapse into a primary button plus a More menu.
- Report a bug is now a full page (`/tickets/new`, also `/tickets/:id/edit`): sectioned cards, big priority/severity colour cards, drag-and-drop
  evidence, assignee picker with per-person labels, sticky action bar.
- One custom `Dropdown` (shadcn Select) replaces every native `<select>`; options can carry a colour.
- Charts ported from Bookleaf: larger cards, legend as colour-keyed figures in the header (nothing outside the chart), labels written inside ring
  slices, treemap tiles and bars; per-developer speed bars.
- Tickets list is now ticket cards with attention tabs; solid status/priority/severity chips everywhere.

### Phases 3-7: workflow, collaboration, Slack, analytics
- Status workflow with role gates (`apps/tickets/workflow.py`): developers start work and mark their
  part ready; QA verifies, closes, reopens (reason required, counts toward reopen rate).
- Approval requests for Won't fix / Duplicate (must point at a ticket in the same project) /
  Needs info; QA approves or declines (note required); QA status changes supersede pending requests.
- **Multiple assignees per ticket** with an optional label per person (Frontend, Backend…). Each
  assignee marks their own part ready and the ticket moves to Ready for QA when all have; reopen
  resets every part; one person can release while the others stay. Existing single assignees were
  migrated to assignment rows.
- Comments, attachments (images, video, PDF, text, JSON; 5 files, 10 MB each) and a merged
  conversation + history timeline; per-ticket and per-comment uploads.
- Slack via job queue with retries: new bug to the project channel, thread replies for updates,
  @mentions (opt-out, auto-lookup by email), console fallback without a token, test-message endpoint.
- Analytics API and pages: team overview and trends, per-developer and per-project tables,
  developer self view. Realtime refresh over websockets scoped to project members.
- Frontend: ticket detail page, role-aware dashboards, analytics, assignee picker, Slack test button,
  responsive tables. `seed_demo` builds projects, a frontend+backend ticket and 30 days of history.
- Tests: 134 backend tests (workflow, approvals, multi-assignee, comments/attachments, Slack, analytics).

### Phase 2: projects and tickets
- Projects (`/projects/`): name, unique 2-6 character key (ticket IDs like `WEB-12`), description,
  `slack_channel_id`. Archive/unarchive instead of delete. The key locks once tickets exist.
- Many-to-many membership (developers only). QA/super admin see every project; developers only
  their own. Removing a member returns their unfinished tickets to the pool.
- Tickets (`/tickets/`): required priority and severity, environment, steps, expected/actual, build.
  Per-project numbering allocated under a row lock. Milestone timestamps and `reopen_count` are in
  place for Phase 6 analytics. Append-only `TicketActivity` feed.
- Rules in `apps/tickets/services.py`: QA creates, edits, assigns, unassigns; developers pick up
  unassigned tickets in their projects (409 if already taken) and release their own with a required
  reason; closed tickets and archived projects are frozen.
- Filters: `assignee=me|unassigned|<id>`, `open`, `project`, comma-separated `status`/`priority`/`severity`.
- Frontend: Tickets page (role-aware views, report/edit dialog, assign select, pick up, release with
  reason) and Projects page (create/edit, members, archive). `seed_demo` adds sample data.
- Tests: 64 passing (projects, tickets, visibility, assignment rules).

### Phase 1: foundation
- Forked from Bookleaf-Portal; removed AI triage, knowledge base, demo sandboxes, landing page,
  workspaces/tenancy, records, CSAT, and the inbound-email webhook.
- Single-company model: `User.role` is `SUPER_ADMIN`, `QA` or `DEVELOPER`; `slack_member_id` and a
  mention opt-out live on the user.
- Auth: email/password JWT login, refresh, profile (`/auth/me/`), change password.
- Super admin user management (`/users/manage/`), directory for everyone (`/users/`),
  `seed_users` command.
- Frontend: sign-in, role-aware shell, placeholder dashboard, Team page, Profile & Slack page.
- Tests: auth, role permissions, user management, job runner, health (24 passing).
