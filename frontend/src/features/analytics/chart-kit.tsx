import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { fill, on, Panel, type Hue } from '@/components/ds'
import { cn } from '@/lib/utils'

export { fill, on, type Hue }

export const CHART = { reported: 'var(--viz-rose)', closed: 'var(--viz-mint)', grid: 'var(--line)', axis: 'var(--ink-3)' } as const

export const TOOLTIP = {
  contentStyle: { background: 'var(--surface)', border: '1px solid var(--line-strong)', borderRadius: 10, boxShadow: 'var(--shadow-pop)', color: 'var(--ink)', fontSize: 12, padding: '8px 10px' },
  labelStyle: { color: 'var(--ink-3)', marginBottom: 2 },
  itemStyle: { color: 'var(--ink)' },
  cursor: { fill: 'var(--sunken)', opacity: 0.6 },
}

export const AXIS = { fontSize: 12, tickLine: false as const, axisLine: false as const, tick: { fill: CHART.axis } }

/**
 * One card for every chart. A header band (icon tile, title, one plain sentence saying what to read from the chart, and an optional headline
 * figure) sits above a hairline; the chart fills the body. Nothing is drawn outside the chart: names and numbers live inside it or in the header.
 * `summary` is the screen-reader description of the picture.
 */
export function ChartPanel({ icon: Icon, title, description, figure, summary, empty, children, className, bodyClassName }: {
  icon: LucideIcon
  title: string
  description: string
  figure?: ReactNode
  summary: string
  empty?: boolean
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <Panel as="figure" className={cn('flex min-w-0 flex-col overflow-hidden', className)}>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line px-5 py-4 sm:px-6">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-violet-soft text-violet ring-1 ring-violet/20 ring-inset" aria-hidden>
          <Icon className="size-5" />
        </span>
        <figcaption className="min-w-0 flex-1 basis-56">
          <span className="block text-base leading-6 font-semibold tracking-tight text-ink">{title}</span>
          <span className="block text-[13px] leading-5 text-ink-2">{description}</span>
        </figcaption>
        {figure && <div className="ml-auto shrink-0">{figure}</div>}
      </header>
      <div className={cn('flex flex-1 flex-col justify-center p-5 sm:p-6', bodyClassName)}>
        {empty ? (
          <div className="flex h-60 items-center justify-center rounded-control border border-dashed border-line-strong bg-surface-2 text-sm text-ink-2">Nothing to show in this period yet</div>
        ) : (
          <div role="img" aria-label={summary} className="flex flex-1 flex-col justify-center">{children}</div>
        )}
      </div>
    </Panel>
  )
}

/** A headline number for a card header. `color` adds a square that keys it to a series (this is the legend); `tone` colours the number itself. */
export function Figure({ value, label, color, tone }: { value: ReactNode; label: string; color?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="text-right">
      <div className={cn('text-2xl leading-7 font-semibold tracking-tight tabular-nums', tone === 'good' ? 'text-[var(--viz-mint)]' : tone === 'bad' ? 'text-[var(--viz-rose)]' : 'text-ink')}>{value}</div>
      <div className="mt-0.5 flex items-center justify-end gap-1.5 text-xs font-medium text-ink-2">
        {color && <span className="size-2.5 rounded-[3px]" style={{ background: color }} aria-hidden />}
        {label}
      </div>
    </div>
  )
}

export interface Slice {
  key: string
  label: string
  value: number
  hue: Hue
}

/** One wide bar split into solid segments, each labelled inside with its name, share and count. Segments too narrow for text keep a title. */
export function StackBar({ items, height = 120, unit = 'bugs' }: { items: Slice[]; height?: number; unit?: string }) {
  const total = items.reduce((n, i) => n + i.value, 0) || 1
  return (
    <div className="flex w-full gap-1.5" style={{ height }}>
      {items.filter((i) => i.value > 0).map((it) => {
        const share = it.value / total
        return (
          <div
            key={it.key} title={`${it.label}: ${it.value} (${Math.round(share * 100)}%)`}
            className="flex min-w-0 flex-col justify-between overflow-hidden rounded-control p-3 sm:p-4"
            style={{ flexGrow: it.value, flexBasis: 0, background: fill(it.hue), color: on(it.hue) }}
          >
            {share >= 0.1 && <span className="truncate text-sm font-semibold">{it.label}</span>}
            <span className="text-2xl leading-8 font-semibold tracking-tight tabular-nums sm:text-[32px]">
              {share >= 0.06 ? `${Math.round(share * 100)}%` : ''}
              {share >= 0.12 && <span className="ml-2 text-sm font-medium opacity-80 max-sm:hidden">{it.value} {unit}</span>}
            </span>
          </div>
        )
      })}
    </div>
  )
}

/** Horizontal bars, one per row, with the name on the left and the value written inside the bar. */
export function ValueBars({ rows, hue, format }: { rows: { key: string; label: string; value: number | null }[]; hue: Hue; format: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value ?? 0))
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
          <span className="truncate text-sm font-medium text-ink">{r.label}</span>
          <div className="h-11 rounded-control bg-sunken">
            {r.value === null ? (
              <span className="flex h-full items-center px-3 text-[13px] text-ink-3">No data yet</span>
            ) : (
              <div className="flex h-full min-w-[3.5rem] items-center justify-end rounded-control px-3 text-[15px] font-semibold tabular-nums transition-[width] duration-500" style={{ width: `${Math.max(8, (r.value / max) * 100)}%`, background: fill(hue), color: on(hue) }}>
                {format(r.value)}
              </div>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

const TARGET_HUE = { good: 'mint', warn: 'butter', bad: 'rose', none: 'slate' } as const

/** One bar per row, coloured by how it compares with its target (green on target, amber slightly over, red over), a tick at the target, the value inside. */
export function TargetBars({ rows, format }: { rows: { key: string; label: string; value: number | null; target: number | null; health: 'good' | 'warn' | 'bad' | 'none' }[]; format: (v: number) => string }) {
  const scale = Math.max(1, ...rows.map((r) => Math.max(r.value ?? 0, r.target ?? 0))) * 1.08
  return (
    <ul className="space-y-3.5">
      {rows.map((r) => {
        const hue = TARGET_HUE[r.health]
        return (
          <li key={r.key} className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <span className="truncate text-sm font-medium text-ink">{r.label}</span>
            <div>
              <div className="relative h-11 rounded-control bg-sunken">
                {r.value === null ? (
                  <span className="flex h-full items-center px-3 text-[13px] text-ink-3">No data yet</span>
                ) : (
                  <div className="flex h-full min-w-[3.5rem] items-center justify-end rounded-control px-3 text-[15px] font-semibold tabular-nums transition-[width] duration-500" style={{ width: `${Math.max(8, (r.value / scale) * 100)}%`, background: fill(hue), color: on(hue) }}>
                    {format(r.value)}
                  </div>
                )}
                {r.target !== null && <span aria-hidden className="absolute -top-1 -bottom-1 w-0.5 rounded-full bg-ink" style={{ left: `${(r.target / scale) * 100}%` }} />}
              </div>
              {r.target !== null && r.value !== null && (
                <p className="mt-1 text-xs text-ink-3">
                  Target {format(r.target)}
                  {r.value > r.target ? <> · <span className="font-semibold" style={{ color: fill(hue) }}>{format(r.value - r.target)} over</span></> : <> · <span className="font-semibold" style={{ color: fill('mint') }}>within target</span></>}
                </p>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
