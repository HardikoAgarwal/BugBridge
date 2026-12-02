import { format, formatDistanceStrict, parseISO } from 'date-fns'
import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'

import { fill, on } from '@/components/ds'
import { relativeTime } from '@/lib/format'
import type { Ticket, TicketStatus, TimelineItem } from '@/lib/types'
import { cn } from '@/lib/utils'

import { StatusChip } from './meta'
import { activityLook, isOpenStatus } from './ticket-ui'
import { describeActivity } from './timeline'

const took = (from: string, to: string) => formatDistanceStrict(parseISO(to), parseISO(from))

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-control border border-line bg-surface-2 px-3 py-2.5">
      <dt className="truncate text-[11px] font-medium text-ink-3">{label}</dt>
      <dd className="mt-0.5 truncate text-[13px] font-semibold text-ink tabular-nums">{children}</dd>
    </div>
  )
}

/**
 * The bug's life in order, newest first: three figures up top (how old it is, how fast someone picked it up, how long it took to reach QA),
 * then every recorded step with who did it and when, joined by a line.
 */
export function Steps({ ticket, items }: { ticket: Ticket; items: TimelineItem[] }) {
  const steps = items.filter((i): i is Extract<TimelineItem, { type: 'activity' }> => i.type === 'activity').reverse()
  const open = isOpenStatus(ticket.status)
  return (
    <div>
      <dl className="grid grid-cols-3 gap-2.5">
        <Figure label="Reported">{relativeTime(ticket.created_at)}</Figure>
        <Figure label="Picked up in">{ticket.first_assigned_at ? took(ticket.created_at, ticket.first_assigned_at) : open ? 'Waiting' : '—'}</Figure>
        <Figure label="To QA in">{ticket.ready_for_qa_at ? took(ticket.created_at, ticket.ready_for_qa_at) : 'Not yet'}</Figure>
      </dl>
      <ol className="mt-7">
        {steps.map((a, i) => {
          const look = activityLook(a.kind)
          const last = i === steps.length - 1
          const { text, detail } = describeActivity(a.kind, a.data as Record<string, never>)
          const from = a.kind === 'STATUS_CHANGED' ? (a.data.from as TicketStatus) : null
          const to = a.kind === 'STATUS_CHANGED' ? (a.data.to as TicketStatus) : null
          return (
            <li key={a.id} className={cn('relative flex gap-3.5', !last && 'pb-6')}>
              {!last && <span aria-hidden className="absolute top-9 bottom-1 left-[15px] w-px bg-line-strong" />}
              <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-control" style={{ background: fill(look.hue), color: on(look.hue) }}>
                <look.icon className="size-3.5" />
              </span>
              <div className="min-w-0 flex-1 pt-1">
                <p className="text-[13px] leading-5 font-semibold [overflow-wrap:anywhere] text-ink">{text.charAt(0).toUpperCase() + text.slice(1)}</p>
                {from && to && (
                  <div className="mt-1 mb-0.5 flex flex-wrap items-center gap-1.5">
                    <span className="opacity-60"><StatusChip status={from} /></span>
                    <ArrowRight className="size-3.5 shrink-0 text-ink-3" aria-hidden /><span className="sr-only">changed to</span>
                    <StatusChip status={to} />
                  </div>
                )}
                {detail && <p className="mt-0.5 text-[13px] leading-5 [overflow-wrap:anywhere] text-ink-2">“{detail}”</p>}
                <p className="text-xs text-ink-3">{a.actor?.full_name ?? 'System'} · <time dateTime={a.created_at} title={format(parseISO(a.created_at), 'd MMM yyyy, h:mm a')}>{relativeTime(a.created_at)}</time></p>
              </div>
            </li>
          )
        })}
        {steps.length === 0 && <li className="text-[13px] text-ink-3">Assignments and status changes will appear here.</li>}
      </ol>
    </div>
  )
}
