import { format, parseISO } from 'date-fns'
import { Flag, Gauge, LayoutGrid, Siren, TrendingUp, Users } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, Treemap, XAxis, YAxis } from 'recharts'

import { PRIORITY_HUE, SEVERITY_HUE, STATUS_HUE } from '@/features/tickets/ticket-ui'
import { hours } from './Kpi'
import type { Breakdown, DeveloperMetrics, Priority, Severity, TicketStatus, TrendPoint } from '@/lib/types'

import { AXIS, CHART, ChartPanel, Figure, fill, on, StackBar, TargetBars, TOOLTIP, type Hue, type Slice } from './chart-kit'
import { HEALTH_HUE, vsTarget, type Health } from './health'

/** Daily points are noisy on long ranges, so 30 days is shown in 2-day steps and 90 days in weeks. Steps count back from today so the last one is complete. */
function bucketed(rows: TrendPoint[], days: number) {
  const size = days <= 14 ? 1 : days <= 45 ? 2 : 7
  if (size === 1) return { rows, size }
  const out: TrendPoint[] = []
  for (let end = rows.length; end > 0; end -= size) {
    const chunk = rows.slice(Math.max(0, end - size), end)
    out.unshift({ date: chunk[0].date, reported: chunk.reduce((n, v) => n + v.reported, 0), closed: chunk.reduce((n, v) => n + v.closed, 0) })
  }
  return { rows: out, size }
}

/** Reported vs closed over time, edge to edge. The two totals sit in the card header, colour-keyed to the lines: that is the legend. */
export function VolumeChart({ data, days, title = 'Bug volume', className }: { data: TrendPoint[]; days: number; title?: string; className?: string }) {
  const span = Math.min(days || 30, 90)
  const { rows, size } = bucketed(data, span)
  const reported = data.reduce((n, d) => n + d.reported, 0)
  const closed = data.reduce((n, d) => n + d.closed, 0)
  const net = reported - closed
  const step = size === 1 ? 'per day' : size === 2 ? 'every 2 days' : 'per week'
  return (
    <ChartPanel
      icon={TrendingUp} className={className} title={title}
      description={`Bugs reported and closed ${step}. When the green area stays above the red one, the backlog is shrinking.`}
      figure={
        <div className="flex gap-6">
          <Figure value={reported} label="Reported" color={CHART.reported} />
          <Figure value={closed} label="Closed" color={CHART.closed} />
          <Figure value={`${net > 0 ? '+' : ''}${net}`} label="Backlog change" tone={net > 0 ? 'bad' : net < 0 ? 'good' : undefined} />
        </div>
      }
      summary={`Area chart of bugs reported and closed over the last ${span} days. ${reported} reported, ${closed} closed.`}
      empty={!reported && !closed}
    >
      <ResponsiveContainer width="100%" height={360}>
        <AreaChart data={rows} margin={{ top: 8, right: 4, left: -12, bottom: 0 }} tabIndex={-1}>
          <defs>
            {([['reported', CHART.reported], ['closed', CHART.closed]] as const).map(([id, c]) => (
              <linearGradient key={id} id={`g-${id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={c} stopOpacity={0.32} />
                <stop offset="100%" stopColor={c} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={CHART.grid} />
          <XAxis dataKey="date" tickFormatter={(d) => format(parseISO(d), 'd MMM')} {...AXIS} minTickGap={40} tickMargin={10} />
          <YAxis allowDecimals={false} {...AXIS} width={44} />
          <Tooltip {...TOOLTIP} labelFormatter={(d) => format(parseISO(String(d)), 'EEE, d MMM yyyy')} />
          <Area isAnimationActive={false} type="monotone" dataKey="reported" name="Reported" stroke={CHART.reported} strokeWidth={2.5} fill="url(#g-reported)" dot={false} activeDot={{ r: 5 }} />
          <Area isAnimationActive={false} type="monotone" dataKey="closed" name="Closed" stroke={CHART.closed} strokeWidth={2.5} fill="url(#g-closed)" dot={false} activeDot={{ r: 5 }} />
        </AreaChart>
      </ResponsiveContainer>
    </ChartPanel>
  )
}

const RAD = Math.PI / 180

/** Open bugs by priority as a thick ring that fills the card; each slice carries its own name and count inside it. */
export function PriorityChart({ data, className }: { data: Breakdown[]; className?: string }) {
  const total = data.reduce((n, p) => n + p.count, 0)
  const slices = data.filter((p) => p.count > 0).map((p) => ({ ...p, hue: PRIORITY_HUE[p.key as Priority] ?? ('slate' as Hue) }))
  const label = ({ cx, cy, midAngle, innerRadius, outerRadius, payload }: { cx: number; cy: number; midAngle: number; innerRadius: number; outerRadius: number; payload: (typeof slices)[number] }) => {
    const share = payload.count / total
    if (share < 0.05) return null
    const r = (innerRadius + outerRadius) / 2
    const x = cx + r * Math.cos(-midAngle * RAD)
    const y = cy + r * Math.sin(-midAngle * RAD)
    return (
      <text x={x} y={y} textAnchor="middle" fill={on(payload.hue)} pointerEvents="none">
        {share >= 0.08 && <tspan x={x} dy="-0.45em" fontSize={share >= 0.12 ? 13 : 11} fontWeight={600}>{payload.label}</tspan>}
        <tspan x={x} dy={share >= 0.08 ? '1.35em' : '0.35em'} fontSize={share >= 0.12 ? 18 : 14} fontWeight={700}>{payload.count}</tspan>
      </text>
    )
  }
  return (
    <ChartPanel
      icon={Flag} className={className} title="Open by priority" description="How urgent the bugs still open are."
      summary={`Ring chart of open bugs by priority: ${data.map((p) => `${p.label} ${p.count}`).join(', ')}.`} empty={!total}
    >
      <div className="relative h-[320px] w-full sm:h-[400px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart margin={{ top: 0, right: 0, bottom: 0, left: 0 }} tabIndex={-1}>
            <Pie data={slices} dataKey="count" nameKey="label" innerRadius="40%" outerRadius="100%" paddingAngle={2} cornerRadius={8} stroke="var(--surface)" strokeWidth={2} isAnimationActive={false} label={label as never} labelLine={false}>
              {slices.map((s) => <Cell key={s.key} fill={fill(s.hue)} />)}
            </Pie>
            <Tooltip {...TOOLTIP} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center" aria-hidden>
          <span className="text-4xl leading-10 font-semibold tracking-tight text-ink tabular-nums">{total}</span>
          <span className="text-xs font-medium text-ink-2">open bugs</span>
        </div>
      </div>
    </ChartPanel>
  )
}

interface TileProps { x: number; y: number; width: number; height: number; name: string; index: number; depth: number; total: number; hues: Hue[]; counts: number[] }

/** One treemap rectangle: a solid colour per status, the name top-left, the count and share bottom-left, all inside the tile. */
function Tile({ x, y, width, height, name, index, depth, total, hues, counts }: TileProps) {
  const value = counts[index] ?? 0
  if (depth !== 1 || width < 6 || height < 6) return null
  const hue = hues[index] ?? 'slate'
  const room = width > 84 && height > 56
  const chars = Math.max(4, Math.floor((width - 28) / 7.4))
  const color = on(hue)
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={14} fill={fill(hue)} stroke="var(--surface)" strokeWidth={4} />
      {room && (
        <>
          <text x={x + 16} y={y + 30} fill={color} fontSize={14} fontWeight={600}>{name.length > chars ? `${name.slice(0, chars - 1)}…` : name}</text>
          <text x={x + 16} y={y + height - 18} fill={color} fontSize={Math.min(40, Math.max(24, height / 4))} fontWeight={700}>
            {value}
            <tspan dx={8} fontSize={13} fontWeight={500} fillOpacity={0.8}>{Math.round((value / total) * 100)}%</tspan>
          </text>
        </>
      )}
    </g>
  )
}

/** Where the open bugs are in the workflow, as a treemap: bigger tile, more bugs. Names and counts live inside the tiles. */
export function StatusChart({ data, title = 'Open by status', className }: { data: Breakdown[]; title?: string; className?: string }) {
  const rows = data.filter((c) => c.count > 0 && !['CLOSED', 'WONT_FIX', 'DUPLICATE'].includes(c.key)).sort((a, b) => b.count - a.count)
  const total = rows.reduce((n, c) => n + c.count, 0)
  const hues = rows.map((r) => STATUS_HUE[r.key as TicketStatus] ?? 'slate')
  const counts = rows.map((r) => r.count)
  return (
    <ChartPanel
      icon={LayoutGrid} className={className} title={title} description="Where the bugs are in the workflow. Bigger tile, more bugs."
      figure={rows[0] ? <Figure value={`${Math.round((rows[0].count / total) * 100)}%`} label={rows[0].label} /> : undefined}
      summary={`Treemap of open bugs by status: ${rows.map((c) => `${c.label} ${c.count}`).join(', ')}.`} empty={!rows.length}
    >
      <ResponsiveContainer width="100%" height={400}>
        {/* Tile area follows the square root of the count, so one big status can't swallow the chart; the written numbers are the real counts. */}
        <Treemap data={rows.map((c) => ({ name: c.label, weight: Math.sqrt(c.count) }))} dataKey="weight" isAnimationActive={false} content={<Tile {...({ total, hues, counts } as TileProps)} />} />
      </ResponsiveContainer>
    </ChartPanel>
  )
}

/** How bad the open bugs are, as one tall bar with the name and share written inside each segment. */
export function SeverityChart({ data, className }: { data: Breakdown[]; className?: string }) {
  const items: Slice[] = data.map((s) => ({ key: s.key, label: s.label, value: s.count, hue: SEVERITY_HUE[s.key as Severity] ?? 'slate' }))
  const total = items.reduce((n, i) => n + i.value, 0)
  const blockers = items.find((i) => i.key === 'BLOCKER')?.value ?? 0
  return (
    <ChartPanel
      icon={Siren} className={className} title="Open by severity" description="How badly the open bugs break things. A growing red share is an early warning."
      figure={total ? <Figure value={blockers} label="blockers" tone={blockers > 0 ? 'bad' : undefined} /> : undefined}
      summary={`Bar of open bugs by severity: ${items.map((s) => `${s.label} ${s.value}`).join(', ')}.`} empty={!total}
    >
      <StackBar items={items} height={150} />
    </ChartPanel>
  )
}

const hrs = hours

/** Per developer: average working time to hand their part to QA, against the targets of the bugs they handled. The bar turns green, amber or red; a tick marks the target. */
export function DeveloperSpeed({ rows, className }: { rows: DeveloperMetrics[]; className?: string }) {
  const data = rows.map((d) => ({ key: String(d.developer.id), label: d.developer.full_name, value: d.avg_to_ready_hours, target: d.avg_ready_target_hours, health: vsTarget(d.avg_to_ready_hours, d.avg_ready_target_hours) }))
  const counts = (h: Health) => data.filter((d) => d.health === h).length
  return (
    <ChartPanel
      icon={Gauge} className={className} title="Time to ready vs target" description="Average working time from assignment to handing their part to QA. The tick is the target."
      figure={
        <div className="flex gap-5">
          <Figure value={counts('good')} label="on target" color={fill(HEALTH_HUE.good)} />
          <Figure value={counts('warn')} label="slightly over" color={fill(HEALTH_HUE.warn)} />
          <Figure value={counts('bad')} label="over" color={fill(HEALTH_HUE.bad)} />
        </div>
      }
      summary={`Working hours to ready against target: ${data.map((r) => `${r.label} ${r.value === null ? 'none' : hrs(r.value)}${r.target ? ` of ${hrs(r.target)}` : ''}`).join(', ')}.`}
      empty={!data.some((r) => r.value !== null)}
    >
      <TargetBars rows={data} format={hrs} />
    </ChartPanel>
  )
}

/** Open work per developer, with the overdue part in red. Numbers sit inside the bars. */
export function WorkloadChart({ rows, className }: { rows: DeveloperMetrics[]; className?: string }) {
  const total = rows.reduce((n, d) => n + d.open_now, 0)
  const late = rows.reduce((n, d) => n + d.overdue_now, 0)
  const max = Math.max(1, ...rows.map((d) => d.open_now))
  return (
    <ChartPanel
      icon={Users} className={className} title="Open work by developer" description="Bugs each developer holds right now. The red part is already past its target."
      figure={<div className="flex gap-5"><Figure value={total - late} label="on track" color={fill('sky')} /><Figure value={late} label="overdue" color={fill(HEALTH_HUE.bad)} tone={late ? 'bad' : undefined} /></div>}
      summary={`Open bugs per developer: ${rows.map((d) => `${d.developer.full_name} ${d.open_now}, ${d.overdue_now} overdue`).join('; ')}.`} empty={!rows.length}
    >
      <ul className="space-y-3">
        {rows.map((d) => (
          <li key={d.developer.id} className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <span className="truncate text-sm font-medium text-ink">{d.developer.full_name}</span>
            <div className="h-11 rounded-control bg-sunken">
              {d.open_now === 0 ? (
                <span className="flex h-full items-center px-3 text-[13px] text-ink-3">Nothing open</span>
              ) : (
                <div className="flex h-full gap-0.5 transition-[width] duration-500" style={{ width: `${Math.max(12, (d.open_now / max) * 100)}%` }}>
                  {d.open_now - d.overdue_now > 0 && <div className="flex min-w-9 flex-[var(--ok)] items-center justify-center rounded-control text-[15px] font-semibold tabular-nums" style={{ ['--ok' as string]: d.open_now - d.overdue_now, background: fill('sky'), color: on('sky') }}>{d.open_now - d.overdue_now}</div>}
                  {d.overdue_now > 0 && <div className="flex min-w-9 flex-[var(--late)] items-center justify-center rounded-control text-[15px] font-semibold tabular-nums" style={{ ['--late' as string]: d.overdue_now, background: fill(HEALTH_HUE.bad), color: on(HEALTH_HUE.bad) }}>{d.overdue_now}</div>}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </ChartPanel>
  )
}
