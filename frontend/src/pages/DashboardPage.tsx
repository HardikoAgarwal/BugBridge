import { useQuery } from '@tanstack/react-query'
import { Bug, CheckCheck, ClipboardCheck, HandHelping, HelpCircle, Inbox, ListChecks, Plus, RotateCcw, Timer, UserX, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { useAuth } from '@/auth/AuthContext'
import { Chip, EmptyState, ErrorState, Panel, SkeletonRows } from '@/components/ds'
import { Button } from '@/components/ui/button'
import { CHART } from '@/features/analytics/chart-kit'
import { Compare, Detail, hours, Kpi, KpiGrid, Spark } from '@/features/analytics/Kpi'
import { PriorityChip, StatusChip } from '@/features/tickets/meta'
import { analyticsApi, ticketsApi, type TicketFilters } from '@/lib/endpoints'
import { firstName, relativeTime } from '@/lib/format'
import { isQaSide, ROLE_LABEL, type Ticket } from '@/lib/types'

/** A card with a header band (icon tile, title, one sentence, optional link) over a list of bugs. */
function ListPanel({ icon: Icon, title, description, filters, empty, className }: { icon: LucideIcon; title: string; description: string; filters: TicketFilters; empty: string; className?: string }) {
  const q = useQuery({ queryKey: ['tickets', 'dashboard', filters], queryFn: () => ticketsApi.list({ page_size: 5, ...filters }) })
  return (
    <Panel as="section" className={`flex min-w-0 flex-col overflow-hidden ${className ?? ''}`}>
      <header className="flex items-center gap-3.5 border-b border-line px-5 py-4 sm:px-6">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-violet-soft text-violet ring-1 ring-violet/20 ring-inset" aria-hidden><Icon className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base leading-6 font-semibold tracking-tight text-ink">{title}</h2>
          <p className="text-[13px] leading-5 text-ink-2">{description}</p>
        </div>
        {q.data && <Chip size="md" tone={q.data.count ? 'blue' : 'slate'}>{q.data.count}</Chip>}
      </header>
      <div className="flex-1">
        {q.isLoading ? <div className="p-5"><SkeletonRows rows={2} /></div> : q.error ? <div className="p-5"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div> : !q.data?.results.length ? (
          <EmptyState icon={CheckCheck} title={empty} className="m-5 border-0 bg-transparent" />
        ) : (
          <ul className="divide-y divide-line">
            {q.data.results.map((t: Ticket) => (
              <li key={t.id}>
                <Link to={`/tickets/${t.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-3.5 transition-colors hover:bg-surface-2 sm:px-6">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-sunken font-mono text-[11px] font-bold text-ink-2" aria-hidden>{t.project.key}</span>
                  <div className="min-w-[10rem] flex-1">
                    <p className="truncate text-[15px] font-semibold text-ink">{t.title}</p>
                    <p className="mt-0.5 truncate text-[13px] text-ink-3"><span className="font-mono">{t.key}</span> · {t.project.name} · {relativeTime(t.created_at)}</p>
                  </div>
                  {t.pending_approval && <Chip tone="amber" size="sm">{t.pending_approval.kind_label}?</Chip>}
                  <PriorityChip priority={t.priority} />
                  <StatusChip status={t.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      {q.data && q.data.count > 5 && (
        <footer className="border-t border-line px-5 py-3 text-right sm:px-6">
          <Link to="/tickets" className="text-sm font-semibold text-brand hover:underline">View all {q.data.count}</Link>
        </footer>
      )}
    </Panel>
  )
}

export function DashboardPage() {
  const { user } = useAuth()
  const [hour] = useState(() => new Date().getHours())
  if (!user) return null
  const qa = isQaSide(user.role)
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] leading-8 font-semibold tracking-tight">{greeting}, {firstName(user.full_name)}</h1>
          <p className="mt-1 text-ink-2">{qa ? 'Here is where the team and its bugs stand today.' : 'Here is what is on your plate and what you could pick up.'} <span className="text-ink-3">Signed in as {ROLE_LABEL[user.role]}.</span></p>
        </div>
        {qa ? (
          <Button asChild><Link to="/tickets/new"><Plus aria-hidden /> Report a bug</Link></Button>
        ) : (
          <Button asChild variant="outline"><Link to="/tickets"><ListChecks aria-hidden /> All tickets</Link></Button>
        )}
      </div>
      {qa ? <QaDashboard /> : user.role === 'DEVELOPER' ? <DeveloperDashboard /> : null}
    </div>
  )
}

function QaDashboard() {
  const overview = useQuery({ queryKey: ['analytics', 'overview', { days: 30 }], queryFn: () => analyticsApi.overview({ days: 30 }) })
  const o = overview.data
  const reopened = o?.by_status.find((s) => s.key === 'REOPENED')?.count ?? 0
  return (
    <>
      <KpiGrid loading={!o}>
        {o && (
          <>
            <Kpi icon={Inbox} label="New bugs · 30 days" value={o.summary.reported} compare={<Compare now={o.summary.reported} before={o.previous?.reported} goodWhen="down" />} visual={<Spark id="d-rep" data={o.trend.map((x) => x.reported)} color={CHART.reported} />} />
            <Kpi icon={CheckCheck} label="Closed · 30 days" value={o.summary.closed} compare={<Compare now={o.summary.closed} before={o.previous?.closed} goodWhen="up" />} visual={<Spark id="d-clo" data={o.trend.map((x) => x.closed)} color={CHART.closed} />} />
            <Kpi icon={ClipboardCheck} label="Awaiting your review" value={o.awaiting_qa} compare={<p className="text-xs text-ink-2">Fixes the developers say are ready</p>} visual={<Detail label="Reopened right now" value={reopened} />} />
            <Kpi icon={UserX} label="Unassigned" value={o.summary.unassigned_now} compare={<p className="text-xs text-ink-2">Open bugs nobody has picked up</p>} visual={<Detail label="Open bugs in total" value={o.summary.open_now} />} />
          </>
        )}
      </KpiGrid>
      <div className="grid gap-6 lg:grid-cols-2">
        <ListPanel icon={ClipboardCheck} title="Ready for your review" description="Developers say these are fixed." filters={{ status: 'READY_FOR_QA' }} empty="Nothing waiting for review" />
        <ListPanel icon={HelpCircle} title="Waiting for your decision" description="Won't fix, duplicate and needs-info requests." filters={{ pending_approval: true }} empty="No pending requests" />
        <ListPanel icon={UserX} title="Unassigned" description="Open bugs nobody has picked up." filters={{ assignee: 'unassigned', open: true }} empty="Everything has an owner" />
        <ListPanel icon={RotateCcw} title="Reopened" description="Fixes that didn't hold up." filters={{ status: 'REOPENED' }} empty="No reopened bugs" />
      </div>
    </>
  )
}

function DeveloperDashboard() {
  const me = useQuery({ queryKey: ['analytics', 'me', { days: 30 }], queryFn: () => analyticsApi.me({ days: 30 }) })
  const m = me.data
  return (
    <>
      <KpiGrid loading={!m}>
        {m && (
          <>
            <Kpi icon={Bug} label="On my plate" value={m.summary.open_now} compare={<p className="text-xs text-ink-2">{m.summary.in_progress_now} in progress</p>} visual={<Detail label="Sent to QA · 30 days" value={m.summary.sent_to_qa} />} />
            <Kpi icon={HandHelping} label="Up for grabs" value={m.available_to_pick_up} compare={<p className="text-xs text-ink-2">Unassigned in my projects</p>} visual={<Detail label="Waiting on me" value={m.summary.open_now} />} />
            <Kpi icon={CheckCheck} label="Closed · 30 days" value={m.summary.closed} compare={<Compare now={m.summary.closed} before={m.previous?.closed} goodWhen="up" />} visual={<Spark id="dd-clo" data={m.trend.map((x) => x.closed)} color={CHART.closed} />} />
            <Kpi icon={Timer} label="Time to ready" value={hours(m.summary.avg_to_ready_hours)} compare={<Compare now={m.summary.avg_to_ready_hours} before={m.previous?.avg_to_ready_hours} goodWhen="down" show={hours} />} visual={<Detail label="Reopened" value={m.summary.reopened} />} />
          </>
        )}
      </KpiGrid>
      <div className="grid gap-6 lg:grid-cols-2">
        <ListPanel icon={ListChecks} title="My tickets" description="Bugs assigned to you." filters={{ assignee: 'me', open: true }} empty="Nothing assigned to you" />
        <ListPanel icon={HandHelping} title="Pick one up" description="Unassigned bugs in your projects." filters={{ assignee: 'unassigned', open: true }} empty="No unassigned bugs right now" />
      </div>
    </>
  )
}
