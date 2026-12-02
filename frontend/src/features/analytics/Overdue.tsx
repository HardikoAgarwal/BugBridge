import { AlarmClock, CheckCircle2 } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Avatar } from '@/components/ds/Avatar'
import { PriorityChip } from '@/features/tickets/meta'
import type { DeveloperMetrics, OverdueItem } from '@/lib/types'

import { ChartPanel, Figure } from './chart-kit'
import { HealthChip } from './health'
import { hours } from './Kpi'

type Item = OverdueItem & { owner?: string }

/** Bugs developers are sitting on past their target, worst first. The list a QA admin would chase on Monday morning. */
export function OverduePanel({ developers, items, mine = false, className }: { developers?: DeveloperMetrics[]; items?: OverdueItem[]; mine?: boolean; className?: string }) {
  const all: Item[] = items ?? (developers ?? []).flatMap((d) => d.overdue_items.map((i) => ({ ...i, owner: d.developer.full_name }))).sort((a, b) => b.over_by_hours - a.over_by_hours)
  const total = developers ? developers.reduce((n, d) => n + d.overdue_now, 0) : all.length
  return (
    <ChartPanel
      icon={AlarmClock} className={className} title={mine ? 'Needs your attention' : 'Overdue right now'}
      description={mine ? 'Your open bugs that have taken longer than their target.' : 'Open bugs that have taken longer than their target, worst first.'}
      figure={<Figure value={total} label="overdue" tone={total ? 'bad' : 'good'} />}
      summary={`${total} overdue bugs${all.length ? `: ${all.slice(0, 5).map((i) => `${i.key} over by ${i.over_by_hours} hours`).join(', ')}` : ''}.`}
    >
      {all.length === 0 ? (
        <p className="flex items-center gap-2 rounded-control bg-mint px-4 py-4 text-sm font-medium text-mint-ink"><CheckCircle2 className="size-5" aria-hidden /> Nothing is overdue. Everything open is inside its target.</p>
      ) : (
        <ul className="-my-1 divide-y divide-line">
          {all.slice(0, 8).map((i) => (
            <li key={i.id}>
              <Link to={`/tickets/${i.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-3 transition-colors hover:bg-surface-2">
                {i.owner && <Avatar name={i.owner} size="sm" />}
                <div className="min-w-[10rem] flex-1">
                  <p className="truncate text-[15px] font-semibold text-ink">{i.title}</p>
                  <p className="truncate text-[13px] text-ink-3"><span className="font-mono">{i.key}</span> · {i.project}{i.owner ? ` · ${i.owner}` : ''}</p>
                </div>
                <PriorityChip priority={i.priority} />
                <span className="text-[13px] text-ink-3">{hours(i.hours_open)} of {hours(i.target_hours)}</span>
                <HealthChip health="bad">+{hours(i.over_by_hours)} late</HealthChip>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </ChartPanel>
  )
}
