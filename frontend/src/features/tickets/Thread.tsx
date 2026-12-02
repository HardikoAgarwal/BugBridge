import { format, isToday, isYesterday, parseISO } from 'date-fns'
import { ArrowDown, Loader2, Send } from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useMutation } from '@tanstack/react-query'

import { Avatar, Chip, fill } from '@/components/ds'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/api'
import { ticketsApi } from '@/lib/endpoints'
import { relativeTime } from '@/lib/format'
import { isQaSide, ROLE_LABEL, type Attachment, type Ticket, type TimelineItem, type UserBrief } from '@/lib/types'
import { cn } from '@/lib/utils'

import { activityLook } from './ticket-ui'
import { AttachmentList, describeActivity } from './timeline'

const dayLabel = (iso: string) => {
  const d = parseISO(iso)
  return isToday(d) ? 'Today' : isYesterday(d) ? 'Yesterday' : format(d, 'EEE, d MMM yyyy')
}

function Time({ value, className }: { value: string; className?: string }) {
  return <time dateTime={value} title={format(parseISO(value), 'd MMM yyyy, h:mm a')} className={className}>{relativeTime(value)}</time>
}

function DayDivider({ label }: { label: string }) {
  return (
    <li className="flex items-center gap-3 py-1 text-[11px] font-semibold tracking-wide text-ink-3 uppercase" aria-hidden>
      <span className="h-px flex-1 bg-line" />
      {label}
      <span className="h-px flex-1 bg-line" />
    </li>
  )
}

/** Something that happened to the bug, as one quiet centred line: the action's icon in its colour, what changed, who did it. */
function EventRow({ item }: { item: Extract<TimelineItem, { type: 'activity' }> }) {
  const { icon: Icon, hue } = activityLook(item.kind)
  const { text, detail } = describeActivity(item.kind, item.data as Record<string, never>)
  return (
    <li className="flex justify-center px-6">
      <div className="max-w-full text-center text-[12.5px] leading-5 text-ink-3">
        <p className="inline-flex max-w-full flex-wrap items-center justify-center gap-x-1.5">
          <Icon className="size-3.5 shrink-0" style={{ color: fill(hue) }} aria-hidden />
          <span><span className="font-semibold text-ink-2">{item.actor?.full_name ?? 'Someone'}</span> {text}</span>
          <span>· <Time value={item.created_at} /></span>
        </p>
        {detail && <p className="mx-auto mt-0.5 max-w-md rounded-control bg-sunken px-2.5 py-1 text-[12.5px] text-ink-2 [overflow-wrap:anywhere]">“{detail}”</p>}
      </div>
    </li>
  )
}

function Bubble({ author, mine, time, children, attachments }: { author: UserBrief | null; mine: boolean; time: string; children: ReactNode; attachments?: Attachment[] }) {
  const name = author?.full_name ?? 'Someone'
  return (
    <li className={cn('flex items-end gap-2.5', mine && 'flex-row-reverse')}>
      <Avatar name={name} size="sm" className="shrink-0" />
      <div className={cn('flex max-w-[90%] min-w-0 flex-col sm:max-w-[82%]', mine ? 'items-end' : 'items-start')}>
        <div className={cn('mb-1 flex flex-wrap items-center gap-2 px-1 text-xs', mine && 'flex-row-reverse')}>
          <span className="font-semibold text-ink">{mine ? 'You' : name}</span>
          {author && <Chip size="sm" tone={isQaSide(author.role) ? 'blue' : 'slate'}>{ROLE_LABEL[author.role]}</Chip>}
          <Time value={time} className="text-ink-3" />
        </div>
        <div
          className={cn(
            'min-w-0 rounded-panel px-4 py-3 text-[15px] leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap',
            mine ? 'rounded-br-sm border border-violet/20 bg-violet-soft text-ink shadow-[0_1px_2px_rgb(11_122_92/0.08)]' : 'rounded-bl-sm border border-line bg-bubble text-ink shadow-panel',
          )}
        >
          {children}
          {attachments && <AttachmentList items={attachments} />}
        </div>
      </div>
    </li>
  )
}

/**
 * The conversation: the report itself as the first bubble, then everyone's messages and every step in between (assignments, status
 * changes, approvals) as quiet event rows. Date dividers; sticks to the bottom as new things arrive, or offers a jump pill when you scrolled up.
 */
export function Thread({ ticket, items, meId }: { ticket: Ticket; items: TimelineItem[]; meId?: number }) {
  const scroller = useRef<HTMLDivElement>(null)
  const stuck = useRef(true)
  const [unseen, setUnseen] = useState(0)
  const last = useRef(0)

  const rows = useMemo(() => items.filter((i) => !(i.type === 'activity' && i.kind === 'CREATED')), [items])

  useLayoutEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight })
  }, [])
  useEffect(() => {
    if (rows.length <= last.current) return
    if (last.current !== 0) {
      if (stuck.current) scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' })
      else setUnseen((n) => n + (rows.length - last.current))
    }
    last.current = rows.length
  }, [rows.length])

  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    if (stuck.current) setUnseen(0)
  }

  // A date divider goes before the first entry of each day (the report itself counts as entry zero).
  const stamps = [ticket.created_at, ...rows.map((r) => r.created_at)]
  const divider = (i: number) => (i === 0 || dayLabel(stamps[i]) !== dayLabel(stamps[i - 1]) ? <DayDivider label={dayLabel(stamps[i])} /> : null)

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scroller} onScroll={onScroll} className="scroll-quiet h-full overflow-y-auto px-4 py-5 sm:px-6">
        <ol className="flex w-full flex-col gap-4" aria-label="Conversation">
          {divider(0)}
          <Bubble author={ticket.reporter} mine={ticket.reporter.id === meId} time={ticket.created_at}>
            <span className="mb-1 block text-[11px] font-bold tracking-[0.08em] text-ink-3 uppercase">Reported this bug</span>
            {ticket.description}
          </Bubble>
          {rows.map((item, i) => (
            <Fragment key={`${item.type}${item.id}`}>
              {divider(i + 1)}
              {item.type === 'comment' ? (
                <Bubble author={item.author} mine={item.author?.id === meId} time={item.created_at} attachments={item.attachments}>{item.body}</Bubble>
              ) : (
                <EventRow item={item} />
              )}
            </Fragment>
          ))}
        </ol>
      </div>
      {unseen > 0 && (
        <button
          type="button" onClick={() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }); setUnseen(0) }}
          className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-chip bg-ink px-3 py-1.5 text-xs font-semibold text-canvas shadow-pop"
        >
          <ArrowDown className="size-3.5" aria-hidden /> {unseen} new
        </button>
      )}
    </div>
  )
}

/** The message box under the conversation, as wide as the conversation itself. Enter sends; Shift+Enter makes a new line. Files go on the Details tab. */
export function Composer({ ticketId, onSent, disabled }: { ticketId: number; onSent: () => void; disabled?: boolean }) {
  const [body, setBody] = useState('')
  const send = useMutation({
    mutationFn: () => ticketsApi.comment(ticketId, body.trim()),
    onSuccess: () => { setBody(''); onSent() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const ready = !!body.trim() && !send.isPending
  const submit = (e?: FormEvent) => { e?.preventDefault(); if (ready) send.mutate() }
  return (
    <form onSubmit={submit} className="shrink-0 border-t border-line bg-surface p-3 sm:p-4">
      <div className="w-full rounded-panel border border-line-strong bg-surface-2 p-2 transition-colors focus-within:border-violet focus-within:ring-2 focus-within:ring-violet/25">
        <Textarea
          aria-label="Write a message" rows={2} value={body} disabled={disabled} placeholder="Write a message to the team…"
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }}
          className="min-h-12 w-full resize-none border-0 bg-transparent px-2 py-1.5 shadow-none focus-visible:ring-0"
        />
        <div className="flex items-center justify-between gap-2 px-1 pt-1">
          <span className="hidden text-xs text-ink-3 sm:inline">Enter to send · Shift+Enter for a new line</span>
          <Button type="submit" size="sm" className="ml-auto" disabled={!ready || disabled}>{send.isPending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Send</Button>
        </div>
      </div>
    </form>
  )
}
