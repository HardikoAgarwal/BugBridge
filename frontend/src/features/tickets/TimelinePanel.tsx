import { History, PanelRightClose, PanelRightOpen } from 'lucide-react'
import { useState } from 'react'

import type { Ticket, TimelineItem } from '@/lib/types'
import { cn } from '@/lib/utils'

import { Steps } from './Steps'

const KEY = 'bugbridge.timeline.collapsed'

/**
 * The bug's timeline beside the details. It collapses to a slim rail (just the icon, the count and the word, turned sideways) so the
 * details can use the whole width; the choice is remembered.
 */
export function TimelinePanel({ ticket, items }: { ticket: Ticket; items: TimelineItem[] }) {
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(KEY) === '1' } catch { return false }
  })
  const toggle = () =>
    setCollapsed((c) => {
      try { localStorage.setItem(KEY, c ? '0' : '1') } catch { /* ignore */ }
      return !c
    })
  const count = items.filter((i) => i.type === 'activity').length

  return (
    <aside
      aria-label="Timeline"
      className={cn('flex shrink-0 flex-col overflow-hidden rounded-panel border border-line bg-surface shadow-panel transition-[width] duration-200 min-[1180px]:min-h-0 min-[1180px]:self-stretch', collapsed ? 'min-[1180px]:w-14' : 'min-[1180px]:w-[400px]')}
    >
      <button
        type="button" onClick={toggle} aria-expanded={!collapsed} aria-label={collapsed ? 'Show the timeline' : 'Hide the timeline'}
        className={cn('flex w-full items-center gap-3 px-5 py-4 text-left hover:bg-surface-2', collapsed ? 'min-[1180px]:flex-col min-[1180px]:px-0 min-[1180px]:py-5' : 'border-b border-line')}
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-violet-soft text-violet ring-1 ring-violet/20 ring-inset" aria-hidden><History className="size-[18px]" /></span>
        <span className={cn('flex-1 text-base font-semibold tracking-tight text-ink', collapsed && 'min-[1180px]:hidden')}>Timeline <span className="text-sm font-medium text-ink-3">{count}</span></span>
        {collapsed && <span className="hidden text-xs font-semibold text-ink-3 [writing-mode:vertical-rl] min-[1180px]:block">Timeline · {count}</span>}
        {collapsed ? <PanelRightOpen className="size-5 text-ink-2 min-[1180px]:mt-1" aria-hidden /> : <PanelRightClose className="size-5 text-ink-2" aria-hidden />}
      </button>
      <div className={cn('scroll-quiet max-h-[32rem] overflow-y-auto p-5 min-[1180px]:max-h-none min-[1180px]:min-h-0 min-[1180px]:flex-1', collapsed && 'hidden')}>
        <Steps ticket={ticket} items={items} />
      </div>
    </aside>
  )
}
