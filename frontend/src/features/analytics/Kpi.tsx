import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Area, AreaChart, ResponsiveContainer, YAxis } from 'recharts'

import { Panel, Skeleton } from '@/components/ds'

import { fill, on, type Hue } from './chart-kit'

/** Working hours as plain hours ("26h"), minutes under an hour. Days would be ambiguous: a working day is not 24 hours. */
export const hours = (h: number | null) => (h === null ? '—' : h < 1 ? `${Math.round(h * 60)}m` : `${h.toFixed(h < 10 ? 1 : 0)}h`)
export const percent = (r: number | null) => (r === null ? '—' : `${Math.round(r * 100)}%`)

/**
 * The comparison line under a figure: a solid arrow pill with the change, then the earlier figure in words.
 * Green means better and red means worse (`goodWhen` says which direction is better); direction is also spelled out for screen readers.
 */
export function Compare({ now, before, goodWhen, show = (n) => String(n), period = 'previous period' }: { now: number | null; before: number | null | undefined; goodWhen: 'up' | 'down'; show?: (n: number) => string; period?: string }) {
  if (before === null || before === undefined) return <p className="truncate text-xs whitespace-nowrap text-ink-2">No earlier data</p>
  const diff = (now ?? 0) - before
  const hue: Hue = diff === 0 ? 'slate' : (diff > 0) === (goodWhen === 'up') ? 'mint' : 'rose'
  const Icon = diff === 0 ? Minus : diff > 0 ? ArrowUpRight : ArrowDownRight
  const amount = before === 0 ? String(Math.abs(Math.round(diff * 10) / 10)) : `${Math.abs(Math.round((diff / before) * 100))}%`
  return (
    <div className="flex items-center gap-2 whitespace-nowrap">
      <span className="inline-flex shrink-0 items-center gap-0.5 rounded-chip py-0.5 pr-2 pl-1.5 text-xs font-semibold tabular-nums" style={{ background: fill(hue), color: on(hue) }}>
        <Icon className="size-3.5" aria-hidden />
        {diff === 0 ? 'Same' : amount}
        <span className="sr-only">{diff > 0 ? ' higher' : diff < 0 ? ' lower' : ''}, {hue === 'mint' ? 'an improvement' : hue === 'rose' ? 'worse' : 'unchanged'}, compared with the {period}</span>
      </span>
      <span className="min-w-0 truncate text-xs text-ink-2">vs <span className="font-semibold text-ink">{show(before)}</span> last period</span>
    </div>
  )
}

/** A trend line with no hover, tooltip or focus: it is a picture, the number above it is the data. */
export function Spark({ data, color, id }: { data: number[]; color: string; id: string }) {
  const rows = data.map((v, i) => ({ i, v }))
  return (
    <div className="pointer-events-none w-full" aria-hidden>
      <ResponsiveContainer width="100%" height={64}>
        <AreaChart data={rows} margin={{ top: 4, right: 0, bottom: 0, left: 0 }} tabIndex={-1}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.4} />
              <stop offset="100%" stopColor={color} stopOpacity={0.03} />
            </linearGradient>
          </defs>
          <YAxis hide domain={[0, 'dataMax + 1']} />
          <Area isAnimationActive={false} type="monotone" dataKey="v" stroke={color} strokeWidth={2.5} fill={`url(#${id})`} dot={false} activeDot={false} tooltipType="none" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

/** A quiet two-part strip used where a card has no trend line: a label on the left, a figure on the right. */
export function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <dl className="flex w-full flex-col gap-0.5 rounded-control bg-sunken px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
      <dt className="text-xs font-medium text-ink-2">{label}</dt>
      <dd className="text-xl leading-6 font-semibold text-ink tabular-nums">{value}</dd>
    </dl>
  )
}

export function Kpi({ icon: Icon, label, value, compare, visual }: { icon: LucideIcon; label: string; value: ReactNode; compare: ReactNode; visual: ReactNode }) {
  return (
    <Panel className="flex min-w-0 flex-col p-4 sm:p-5">
      <div className="flex items-center gap-2.5 text-sm font-semibold text-ink-2">
        <span className="flex size-9 items-center justify-center rounded-control bg-violet-soft text-violet ring-1 ring-violet/20 ring-inset">
          <Icon className="size-[18px]" aria-hidden />
        </span>
        {label}
      </div>
      <div className="mt-4 text-4xl leading-10 font-semibold tracking-tight text-ink tabular-nums sm:text-[44px] sm:leading-[48px]">{value}</div>
      <div className="mt-2.5">{compare}</div>
      <div className="mt-4 flex min-h-16 flex-1 items-end">{visual}</div>
    </Panel>
  )
}

export function KpiGrid({ children, loading }: { children?: ReactNode; loading?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      {loading ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-64 rounded-panel" />) : children}
    </div>
  )
}
