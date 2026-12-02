import { HandHelping, UserPlus } from 'lucide-react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'

import { fill, on, type Hue } from '@/components/ds'
import { Button } from '@/components/ui/button'
import { relativeTime } from '@/lib/format'
import type { Ticket } from '@/lib/types'
import { cn } from '@/lib/utils'

import { AssigneeStack } from './assignees'
import { PriorityChip, SeverityChip, StatusChip } from './meta'
import { FACT_LABEL, Barcode } from './TicketHeader'
import { PRIORITY_HUE, STATUS_HUE, isOpenStatus } from './ticket-ui'

interface Tab { key: string; label: string; hue: Hue }

/** What needs attention, as solid tabs hanging off the card's top-left edge. */
function attentionTabs(t: Ticket, qa: boolean, meId?: number): Tab[] {
  const tabs: Tab[] = []
  if (t.pending_approval) tabs.push({ key: 'ask', label: qa ? `Decide: ${t.pending_approval.kind_label}` : `Waiting on QA: ${t.pending_approval.kind_label}`, hue: 'butter' })
  if (t.status === 'READY_FOR_QA') tabs.push({ key: 'ready', label: qa ? 'Ready for your review' : 'With QA', hue: 'butter' })
  if (t.status === 'REOPENED') tabs.push({ key: 'reopened', label: 'Reopened', hue: 'rose' })
  if (t.status === 'NEEDS_INFO') tabs.push({ key: 'info', label: 'Needs info', hue: 'peach' })
  if (isOpenStatus(t.status) && !t.assignees.length) tabs.push({ key: 'free', label: 'Up for grabs', hue: 'sky' })
  if (t.assignees.some((a) => a.user.id === meId) && isOpenStatus(t.status) && t.status !== 'READY_FOR_QA' && t.status !== 'VERIFIED') tabs.push({ key: 'mine', label: 'Yours', hue: 'lav' })
  return tabs.slice(0, 2)
}

/**
 * A bug drawn like a ticket, kept short. Main part: the title and what is wrong, then status, severity and the times. Stub (tinted by priority, behind a
 * dashed perforation with notches): reference, barcode, priority, project and who is on it. Attention badges hang off the top-left edge. The whole card opens
 * the bug; the buttons sit above it.
 */
export function BugCard({ ticket: t, qa, meId, onPickUp, onAssign, busy }: {
  ticket: Ticket
  qa: boolean
  meId?: number
  onPickUp: () => void
  onAssign: () => void
  busy?: boolean
}) {
  const open = isOpenStatus(t.status)
  const band: Hue = open ? PRIORITY_HUE[t.priority] : STATUS_HUE[t.status]
  const stub: CSSProperties = { background: `color-mix(in srgb, ${fill(band)} 24%, var(--surface))`, borderColor: `color-mix(in srgb, ${fill(band)} 65%, transparent)` }
  const tabs = attentionTabs(t, qa, meId)
  return (
    <li className={cn('group relative', tabs.length > 0 && 'mt-10')}>
      <div className="relative rounded-panel [--stub-w:17rem] xl:[--stub-w:22rem]">
        <div className="drop-shadow-[0_1px_2px_rgb(60_40_20/0.10)] drop-shadow-[0_14px_22px_rgb(60_40_20/0.10)]">
          <article className="ticket-notch relative grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-panel bg-surface transition-[filter] has-[a:hover]:brightness-[1.02] lg:grid-cols-[minmax(0,1fr)_var(--stub-w)]">
            <div className="flex min-w-0 flex-col gap-4 p-5 pt-6 sm:pl-8">
              <span className="relative z-10 inline-flex w-fit max-w-full items-center gap-2.5 rounded-control bg-violet-soft px-3.5 py-2 text-base leading-5 font-semibold text-violet ring-1 ring-violet/25 ring-inset">
                <span className="rounded-chip bg-surface px-2 py-0.5 font-mono text-[13px] font-bold">{t.project.key}</span>
                <span className="truncate">{t.project.name}</span>
              </span>
              <div>
                <Link
                  to={`/tickets/${t.id}`} aria-label={`${t.key}: ${t.title}`}
                  className="line-clamp-2 block text-[21px] leading-7 font-semibold tracking-tight text-ink outline-none after:absolute after:inset-0 after:z-0 focus-visible:after:ring-2 focus-visible:after:ring-violet focus-visible:after:ring-inset"
                >
                  {t.title}
                </Link>
                <p className="mt-1.5 line-clamp-2 max-w-[68ch] text-[15px] leading-6 text-ink-2">{t.description}</p>
              </div>
              <div className="mt-auto grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line pt-4 min-[1280px]:grid-cols-4">
                <div><p className={FACT_LABEL}>Status</p><div className="mt-1.5"><StatusChip status={t.status} size="md" /></div></div>
                <div><p className={FACT_LABEL}>Severity</p><div className="mt-1.5"><SeverityChip severity={t.severity} size="md" /></div></div>
                <div><p className={FACT_LABEL}>Reported</p><p className="mt-1.5 text-[15px] leading-7 font-semibold text-ink">{relativeTime(t.created_at)}</p></div>
                <div><p className={FACT_LABEL}>Updated</p><p className="mt-1.5 text-[15px] leading-7 font-semibold text-ink">{relativeTime(t.updated_at)}</p></div>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-4 border-t-2 border-dashed p-5 lg:border-t-0 lg:border-l-2" style={stub}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className={FACT_LABEL}>Bug</p>
                  <p className="font-mono text-xl leading-6 font-bold tracking-tight text-ink">{t.key}</p>
                  <span className="mt-2 block" style={{ color: fill(band) }}><Barcode code={t.key} /></span>
                </div>
                {open && <PriorityChip priority={t.priority} size="md" />}
              </div>
              <div className="relative z-10 rounded-panel border border-line bg-surface p-3.5 shadow-[0_1px_2px_rgb(60_40_20/0.06)]">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <p className={FACT_LABEL}>{t.assignees.length > 1 ? 'Owners' : 'Owner'}</p>
                  <div className="flex gap-1.5">
                    {qa && open && <Button variant="outline" size="sm" onClick={onAssign}><UserPlus aria-hidden /> {t.assignees.length ? 'Change' : 'Assign'}</Button>}
                    {!qa && !t.assignees.length && open && <Button size="sm" disabled={busy} onClick={onPickUp}><HandHelping aria-hidden /> Pick up</Button>}
                  </div>
                </div>
                {t.assignees.length ? (
                  <AssigneeStack assignees={t.assignees} meId={meId} />
                ) : (
                  <div className="flex items-center gap-2.5">
                    <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-control border border-dashed border-line-strong text-xs text-ink-3">?</span>
                    <span className="text-[15px] font-medium text-ink-2 italic">Unassigned</span>
                  </div>
                )}
              </div>
            </div>
          </article>
        </div>
        {tabs.length > 0 && (
          <span className="absolute bottom-full left-8 z-0 flex items-end gap-1.5">
            {tabs.map((tab) => (
              <span key={tab.key} className="inline-flex h-9 items-center rounded-t-xl px-4 text-sm font-semibold whitespace-nowrap" style={{ background: fill(tab.hue), color: on(tab.hue) }}>{tab.label}</span>
            ))}
          </span>
        )}
      </div>
    </li>
  )
}
