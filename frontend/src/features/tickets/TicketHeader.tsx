import { format, parseISO } from 'date-fns'
import { CalendarPlus, Check, ChevronRight, Copy, History, Loader2, RotateCcw, UserPlus, type LucideIcon } from 'lucide-react'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

import { Dropdown } from '@/components/Dropdown'
import { Chip, fill, IconButton, on, type Hue } from '@/components/ds'
import { relativeTime } from '@/lib/format'
import { ENVIRONMENT_LABEL, PRIORITY_LABEL, SEVERITY_LABEL, STATUS_LABEL, type Priority, type Severity, type Ticket, type TicketStatus } from '@/lib/types'

import { AssigneeStack } from './assignees'
import { PRIORITY_HUE, PRIORITY_ICON, SEVERITY_HUE, SEVERITY_ICON, STATUS_HUE, STATUS_ICON, isOpenStatus } from './ticket-ui'

/** The small capital label above every fact (the same one the ticket cards in the list use). */
export const FACT_LABEL = 'text-[11px] font-semibold tracking-[0.1em] text-ink-3 uppercase'

export function Fact({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 ${className ?? ''}`}>
      <dt className={FACT_LABEL}>{label}</dt>
      <dd className="mt-1.5">{children}</dd>
    </div>
  )
}

/** A ticket's reference drawn as a barcode: decorative, but unique per reference. */
export function Barcode({ code }: { code: string }) {
  return (
    <span aria-hidden className="flex h-7 items-stretch opacity-90">
      {Array.from({ length: 26 }, (_, i) => {
        const c = code.charCodeAt(i % code.length) + i * 7
        return <span key={i} style={{ width: 1 + (c % 3), marginRight: 1 + ((c >> 2) % 3), background: 'currentColor' }} />
      })}
    </span>
  )
}

function Stamp({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  const d = parseISO(value)
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Icon className="size-3.5 shrink-0 text-ink-3" aria-hidden />
      <span className="text-ink-3">{label}</span>
      <time dateTime={value} className="font-medium text-ink-2 tabular-nums">
        {format(d, 'd MMM yyyy')} <span className="text-ink-3">·</span> {format(d, 'h:mm a')}
      </time>
      <span className="rounded-chip bg-sunken px-1.5 py-px text-[11.5px] font-medium text-ink-3">{relativeTime(value)}</span>
    </span>
  )
}

/** What the ticket is doing right now, as the solid tab that hangs off the card's top-left edge. */
function stateTab(t: Ticket): { hue: Hue; icon: LucideIcon; text: string } {
  if (t.pending_approval) return { hue: 'butter', icon: STATUS_ICON.NEEDS_INFO, text: `Waiting on QA: ${t.pending_approval.kind_label}` }
  if (!isOpenStatus(t.status)) return { hue: 'slate', icon: STATUS_ICON[t.status], text: STATUS_LABEL[t.status] }
  if (t.status === 'READY_FOR_QA') return { hue: 'butter', icon: STATUS_ICON.READY_FOR_QA, text: 'Waiting for QA to verify' }
  if (t.status === 'VERIFIED') return { hue: 'mint', icon: STATUS_ICON.VERIFIED, text: 'Verified, ready to close' }
  if (t.status === 'REOPENED') return { hue: 'rose', icon: RotateCcw, text: `Reopened ${t.reopen_count}×, needs another round` }
  if (!t.assignees.length) return { hue: 'sky', icon: UserPlus, text: 'Up for grabs · no owner yet' }
  const done = t.assignees.filter((a) => a.part_done_at).length
  if (t.assignees.length > 1) return { hue: 'lav', icon: STATUS_ICON.IN_PROGRESS, text: `${done} of ${t.assignees.length} parts ready` }
  return { hue: STATUS_HUE[t.status], icon: STATUS_ICON[t.status], text: STATUS_LABEL[t.status] }
}

export interface HeaderProps {
  ticket: Ticket
  meId?: number
  qa: boolean
  busy: boolean
  frozen: boolean
  /** Primary and overflow actions, drawn top-right. */
  actions: ReactNode
  onMove: (status: TicketStatus) => void
  onPatch: (patch: { priority?: Priority; severity?: Severity }) => void
  onAssign: () => void
}

/**
 * The bug, drawn as the opened version of its card in the list. The state hangs off the top-left edge like the tab above a card, solid-coloured
 * so it reads at a glance. The main part holds the title, when it was reported and updated, what is wrong in one quoted line beside a rail, and the
 * facts you can change (status, priority, severity, who is on it). The stub on the right, behind the perforation and tinted by priority, holds the
 * reference, the project and the reporter. On small screens the stub stacks underneath.
 */
export function TicketHeader({ ticket: t, meId, qa, busy, frozen, actions, onMove, onPatch, onAssign }: HeaderProps) {
  const [copied, setCopied] = useState(false)
  const open = isOpenStatus(t.status)
  const band: Hue = open ? PRIORITY_HUE[t.priority] : STATUS_HUE[t.status]
  const stub: CSSProperties = { background: `color-mix(in srgb, ${fill(band)} 24%, var(--surface))`, borderColor: `color-mix(in srgb, ${fill(band)} 65%, transparent)` }
  const tab = stateTab(t)
  const TabIcon = tab.icon
  const multi = t.assignees.length > 1
  const moveLabel = (s: TicketStatus) => (s === 'READY_FOR_QA' && !qa && multi ? 'My part is ready' : s === 'CLOSED' && t.status === 'READY_FOR_QA' ? 'Verify & close' : STATUS_LABEL[s])
  const canEdit = qa && !frozen && !t.is_closed

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(t.key)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error('Could not copy. Select the reference and copy it manually.')
    }
  }

  return (
    <div className="relative mt-11">
      <div className="absolute inset-x-5 bottom-full z-0 flex items-end lg:inset-x-8">
        <div className="inline-flex h-8 max-w-full items-center gap-1.5 rounded-t-xl px-3 text-[13px] font-semibold whitespace-nowrap" style={{ background: fill(tab.hue), color: on(tab.hue) }}>
          <TabIcon className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{tab.text}</span>
        </div>
      </div>
      <header aria-label="Ticket summary" className="relative z-10 drop-shadow-[0_1px_2px_rgb(60_40_20/0.10)] drop-shadow-[0_14px_22px_rgb(60_40_20/0.10)]">
        <div className="ticket-notch grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-panel bg-surface [--stub-w:21rem] lg:grid-cols-[minmax(0,1fr)_var(--stub-w)]">
          <div className="min-w-0 px-5 pt-6 pb-6 sm:px-8 sm:pt-8 sm:pb-7">
            <div className="flex flex-wrap items-start gap-3">
              <h1 className="min-w-0 flex-1 basis-64 text-[22px] leading-8 font-semibold tracking-tight [overflow-wrap:anywhere] text-ink sm:text-[26px]" title={t.title}>{t.title}</h1>
              {busy && <span role="status" className="mt-1.5 inline-flex shrink-0 items-center gap-1.5 text-xs text-ink-3"><Loader2 className="size-3 animate-spin" aria-hidden /> Saving…</span>}
              <div className="ml-auto flex shrink-0 items-center gap-1.5">{actions}</div>
            </div>
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
              <Stamp icon={CalendarPlus} label="Reported" value={t.created_at} />
              <span aria-hidden className="h-3.5 w-px bg-line-strong max-sm:hidden" />
              <Stamp icon={History} label="Updated" value={t.updated_at} />
            </p>

            <div aria-label="What is wrong" role="group" className="relative mt-6 pl-4">
              <span aria-hidden className="absolute inset-y-0.5 left-0 w-[3px] rounded-full bg-gradient-to-b from-brand to-[var(--viz-sky)]" />
              <p className="text-[13px] font-bold tracking-[0.08em] text-brand uppercase">What’s wrong</p>
              <p className="mt-1.5 line-clamp-3 text-[14px] leading-5 [overflow-wrap:anywhere] text-ink">{t.description}</p>
            </div>

            <dl className="mt-6 grid gap-x-7 gap-y-4 border-t border-line pt-6 sm:grid-cols-2 xl:grid-cols-4">
              <Fact label="Status">
                <Dropdown
                  ariaLabel="Status" size="sm" disabled={frozen || (!t.allowed_moves.length)} value={t.status} onChange={(v) => v && v !== t.status && onMove(v)}
                  options={[t.status, ...t.allowed_moves].map((s) => ({ value: s, label: moveLabel(s), hue: STATUS_HUE[s], icon: STATUS_ICON[s] }))}
                  className="h-9"
                />
              </Fact>
              <Fact label="Priority">
                <Dropdown
                  ariaLabel="Priority" size="sm" disabled={!canEdit} value={t.priority} onChange={(v) => v && onPatch({ priority: v })} className="h-9"
                  options={(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => ({ value: p, label: PRIORITY_LABEL[p], hue: PRIORITY_HUE[p], icon: PRIORITY_ICON[p] }))}
                />
              </Fact>
              <Fact label="Severity">
                <Dropdown
                  ariaLabel="Severity" size="sm" disabled={!canEdit} value={t.severity} onChange={(v) => v && onPatch({ severity: v })} className="h-9"
                  options={(Object.keys(SEVERITY_LABEL) as Severity[]).map((s) => ({ value: s, label: SEVERITY_LABEL[s], hue: SEVERITY_HUE[s], icon: SEVERITY_ICON[s] }))}
                />
              </Fact>
              <Fact label={multi ? 'Working on it' : 'Owner'}>
                {canEdit ? (
                  <button
                    type="button" onClick={onAssign} aria-label="Change assignees"
                    className="flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-control border border-input bg-surface px-3 text-left shadow-xs transition-colors hover:border-violet/50 focus-visible:ring-2 focus-visible:ring-violet/25 focus-visible:outline-none"
                  >
                    <AssigneeStack assignees={t.assignees} meId={meId} compact />
                    <UserPlus className="size-4 shrink-0 text-ink-3" aria-hidden />
                  </button>
                ) : (
                  <div className="flex h-9 items-center"><AssigneeStack assignees={t.assignees} meId={meId} compact /></div>
                )}
              </Fact>
            </dl>
          </div>

          <div className="flex min-w-0 flex-col justify-between gap-4 border-t-2 border-dashed p-5 sm:p-6 lg:border-t-0 lg:border-l-2" style={stub}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className={FACT_LABEL}>Bug</p>
                <p className="font-mono text-xl leading-6 font-bold tracking-tight text-ink">{t.key}</p>
                <span className="mt-2 block" style={{ color: fill(band) }}><Barcode code={t.key} /></span>
              </div>
              <IconButton label={copied ? 'Copied' : `Copy ${t.key}`} icon={copied ? Check : Copy} onClick={copy} className="-mt-1 -mr-1.5 hover:bg-surface/70" />
            </div>

            <div className="overflow-hidden rounded-panel border border-line bg-surface shadow-[0_1px_2px_rgb(60_40_20/0.06)]">
              <Link to="/tickets" className="group flex items-center gap-3 px-3.5 py-3 transition-colors hover:bg-surface-2" aria-label={`Project ${t.project.name}`}>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-violet-soft font-mono text-xs font-bold text-violet">{t.project.key}</span>
                <span className="min-w-0 flex-1">
                  <span className={`${FACT_LABEL} block`}>Project</span>
                  <span className="block truncate text-[15px] leading-5 font-semibold text-ink">{t.project.name}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />
              </Link>
              {(t.environment || t.build_version) && (
                <div className="flex flex-wrap items-center gap-2 border-t border-line px-3.5 py-2.5">
                  {t.environment && <Chip size="sm">{ENVIRONMENT_LABEL[t.environment]}</Chip>}
                  {t.build_version && <Chip size="sm" className="font-mono">{t.build_version}</Chip>}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
    </div>
  )
}
