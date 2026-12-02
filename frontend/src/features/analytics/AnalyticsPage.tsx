import { useQuery } from '@tanstack/react-query'
import { AlarmClock, Bug, CheckCheck, Gauge, Inbox, RotateCcw, Target, Timer, Users } from 'lucide-react'
import { useState } from 'react'

import { useAuth } from '@/auth/AuthContext'
import { Dropdown } from '@/components/Dropdown'
import { Avatar } from '@/components/ds/Avatar'
import { DataTable, ErrorState, SegmentedControl, TBODY, Td, Th } from '@/components/ds'
import { analyticsApi } from '@/lib/endpoints'
import { isQaSide } from '@/lib/types'

import { CHART } from './chart-kit'
import { DeveloperSpeed, PriorityChart, SeverityChart, StatusChart, VolumeChart, WorkloadChart } from './charts'
import { HEALTH_TEXT, HealthChip, highIsGood, lowIsGood, vsTarget, type Health } from './health'
import { Compare, Detail, hours, Kpi, KpiGrid, percent, Spark } from './Kpi'
import { OverduePanel } from './Overdue'

const PERIODS = [{ days: 7, label: 'Last 7 days' }, { days: 30, label: 'Last 30 days' }, { days: 90, label: 'Last 90 days' }, { days: 0, label: 'All time' }]
type Tab = 'bugs' | 'developers'

/** QA sees the whole team in two tabs (bugs, developers); a developer sees only their own numbers. */
export function AnalyticsPage() {
  const { user } = useAuth()
  return isQaSide(user?.role) ? <QaAnalytics /> : <MyAnalytics />
}

function Header({ title, subtitle, days, setDays, children }: { title: string; subtitle: string; days: number; setDays: (d: number) => void; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[26px] leading-8 font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 text-ink-2">{subtitle}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {children}
        <Dropdown ariaLabel="Time period" size="sm" className="w-40" value={days} onChange={(v) => setDays(v ?? 30)} options={PERIODS.map((p) => ({ value: p.days, label: p.label }))} />
      </div>
    </div>
  )
}

function QaAnalytics() {
  const [tab, setTab] = useState<Tab>('bugs')
  const [days, setDays] = useState(30)
  const [project, setProject] = useState<number | null>(null)
  const params = { days, ...(project ? { project } : {}) }
  const overview = useQuery({ queryKey: ['analytics', 'overview', params], queryFn: () => analyticsApi.overview(params) })
  const devs = useQuery({ queryKey: ['analytics', 'developers', params], queryFn: () => analyticsApi.developers(params) })
  const projects = useQuery({ queryKey: ['analytics', 'projects', { days }], queryFn: () => analyticsApi.projects({ days }) })

  return (
    <div className="space-y-6">
      <Header title="Analytics" subtitle="How bugs and developers are doing, compared with the period before." days={days} setDays={setDays}>
        <Dropdown
          ariaLabel="Project" size="sm" className="w-52" value={project} anyLabel="All projects" onChange={setProject}
          options={(projects.data ?? []).map((p) => ({ value: p.project.id, label: p.project.name, hint: p.project.key }))}
        />
      </Header>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <SegmentedControl<Tab>
          ariaLabel="Analytics sections" value={tab} onChange={setTab} className="p-1.5 [&>button]:h-11 [&>button]:min-w-40 [&>button]:text-[15px]"
          options={[{ value: 'bugs', label: 'Bugs', icon: Bug }, { value: 'developers', label: 'Developers', icon: Users, count: devs.data?.developers.length }]}
        />
        {tab === 'developers' && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
            Colours: <HealthChip health="good">on target</HealthChip> <HealthChip health="warn">up to 25% over</HealthChip> <HealthChip health="bad">over</HealthChip>
          </p>
        )}
      </div>

      {tab === 'bugs' && (<div className="space-y-6">
        {overview.error ? <ErrorState error={overview.error} onRetry={() => overview.refetch()} /> : (
          <>
            <KpiGrid loading={!overview.data}>
              {overview.data && (() => {
                const s = overview.data.summary
                const p = overview.data.previous
                const t = overview.data.trend
                return (
                  <>
                    <Kpi icon={Inbox} label="Reported" value={s.reported} compare={<Compare now={s.reported} before={p?.reported} goodWhen="down" />} visual={<Spark id="k-rep" data={t.map((x) => x.reported)} color={CHART.reported} />} />
                    <Kpi icon={CheckCheck} label="Closed" value={s.closed} compare={<Compare now={s.closed} before={p?.closed} goodWhen="up" />} visual={<Spark id="k-clo" data={t.map((x) => x.closed)} color={CHART.closed} />} />
                    <Kpi icon={Timer} label="Time to pick up" value={hours(s.avg_pickup_hours)} compare={<Compare now={s.avg_pickup_hours} before={p?.avg_pickup_hours} goodWhen="down" show={hours} />} visual={<Detail label="Unassigned right now" value={s.unassigned_now} />} />
                    <Kpi icon={Gauge} label="Report to closed" value={hours(s.avg_end_to_end_hours)} compare={<Compare now={s.avg_end_to_end_hours} before={p?.avg_end_to_end_hours} goodWhen="down" show={hours} />} visual={<Detail label="Reopen rate" value={percent(s.reopen_rate)} />} />
                  </>
                )
              })()}
            </KpiGrid>
            {overview.data && (
              <>
                <VolumeChart data={overview.data.trend} days={days} />
                <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                  <PriorityChart data={overview.data.by_priority} />
                  <StatusChart data={overview.data.by_status} />
                </div>
                <SeverityChart data={overview.data.by_severity} />
              </>
            )}
            <section aria-labelledby="proj-h" className="space-y-6">
              <h2 id="proj-h" className="text-lg font-semibold tracking-tight">Projects</h2>
              {projects.error ? <ErrorState error={projects.error} onRetry={() => projects.refetch()} /> : (
                <DataTable caption="Project health">
                  <thead>
                    <tr><Th className="w-[24%]">Project</Th><Th>Reported</Th><Th>Open</Th><Th>Unassigned</Th><Th>Closed</Th><Th>Pick up</Th><Th>Report→closed</Th><Th>Reopen rate</Th></tr>
                  </thead>
                  <tbody className={TBODY}>
                    {projects.data?.map((p) => (
                      <tr key={p.project.id}>
                        <Td><span className="font-mono text-xs font-semibold text-ink-2">{p.project.key}</span> <span className="font-medium">{p.project.name}</span></Td>
                        <Td>{p.reported}</Td><Td>{p.open_now}</Td><Td>{p.unassigned_now}</Td><Td>{p.closed}</Td><Td>{hours(p.avg_pickup_hours)}</Td><Td>{hours(p.avg_end_to_end_hours)}</Td><Td>{percent(p.reopen_rate)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
              )}
            </section>
          </>
        )}
      </div>)}

      {tab === 'developers' && (<div className="space-y-6">
        {devs.error ? <ErrorState error={devs.error} onRetry={() => devs.refetch()} /> : (
          <>
            <KpiGrid loading={!devs.data}>
              {devs.data && (() => {
                const s = devs.data.summary
                const p = devs.data.previous
                const onTime = highIsGood(s.on_time_rate)
                const ready = vsTarget(s.avg_to_ready_hours, s.avg_ready_target_hours)
                const overdue: Health = s.overdue_now === 0 ? 'good' : 'bad'
                const reopen = lowIsGood(s.reopen_rate)
                return (
                  <>
                    <Kpi
                      icon={Target} label="On-time rate" value={<span className={HEALTH_TEXT[onTime]}>{percent(s.on_time_rate)}</span>}
                      compare={<Compare now={s.on_time_rate === null ? null : s.on_time_rate * 100} before={p?.on_time_rate == null ? p?.on_time_rate : p.on_time_rate * 100} goodWhen="up" show={(n) => `${Math.round(n)}%`} />}
                      visual={<Detail label={s.late_count ? `${s.late_count} late · avg over by` : 'Handed to QA late'} value={<span className={HEALTH_TEXT[s.late_count ? 'bad' : 'good']}>{s.late_count ? hours(s.avg_delay_hours) : 'None'}</span>} />}
                    />
                    <Kpi
                      icon={AlarmClock} label="Overdue right now" value={<span className={HEALTH_TEXT[overdue]}>{s.overdue_now}</span>}
                      compare={<p className="text-xs text-ink-2">{s.overdue_now ? 'Open bugs past their target' : 'Everything open is inside its target'}</p>}
                      visual={<Detail label="Open on developers" value={devs.data.developers.reduce((n, d) => n + d.open_now, 0)} />}
                    />
                    <Kpi
                      icon={Timer} label="Time to ready" value={<span className={HEALTH_TEXT[ready]}>{hours(s.avg_to_ready_hours)}</span>}
                      compare={<Compare now={s.avg_to_ready_hours} before={p?.avg_to_ready_hours} goodWhen="down" show={hours} />}
                      visual={<Detail label="Average target" value={hours(s.avg_ready_target_hours)} />}
                    />
                    <Kpi
                      icon={RotateCcw} label="Reopen rate" value={<span className={HEALTH_TEXT[reopen]}>{percent(s.reopen_rate)}</span>}
                      compare={<Compare now={s.reopen_rate === null ? null : s.reopen_rate * 100} before={p?.reopen_rate == null ? p?.reopen_rate : p.reopen_rate * 100} goodWhen="down" show={(n) => `${Math.round(n)}%`} />}
                      visual={<Detail label="Bugs sent back by QA" value={s.reopened} />}
                    />
                  </>
                )
              })()}
            </KpiGrid>
            {devs.data && (
              <>
                <OverduePanel developers={devs.data.developers} />
                <DeveloperSpeed rows={devs.data.developers} />
                <WorkloadChart rows={devs.data.developers} />
                <section aria-labelledby="dev-h" className="space-y-6">
                  <div className="space-y-2.5">
                    <h2 id="dev-h" className="text-lg font-semibold tracking-tight">Developer scorecard</h2>
                    <p className="text-sm text-ink-2">Each time is shown against the targets of the bugs that developer handled. Developers sharing a bug are each credited.</p>
                  </div>
                  <DataTable caption="Developer scorecard">
                    <thead>
                      <tr><Th className="w-[18%]">Developer</Th><Th>Open</Th><Th>Overdue</Th><Th>Sent to QA</Th><Th>On time</Th><Th>Pick up</Th><Th>To ready</Th><Th>Late by</Th><Th>Reopen</Th></tr>
                    </thead>
                    <tbody className={TBODY}>
                      {devs.data.developers.map((d) => (
                        <tr key={d.developer.id}>
                          <Td><div className="flex items-center gap-2"><Avatar name={d.developer.full_name} size="sm" /><span className="truncate font-medium">{d.developer.full_name}</span></div></Td>
                          <Td>{d.open_now}</Td>
                          <Td>{d.overdue_now ? <HealthChip health="bad">{d.overdue_now}</HealthChip> : <span className="text-ink-3">0</span>}</Td>
                          <Td>{d.sent_to_qa}</Td>
                          <Td>{d.on_time_rate === null ? '—' : <HealthChip health={highIsGood(d.on_time_rate)}>{percent(d.on_time_rate)}</HealthChip>}</Td>
                          <Td>{d.avg_pickup_hours === null ? '—' : <HealthChip health={vsTarget(d.avg_pickup_hours, d.avg_pickup_target_hours)}>{hours(d.avg_pickup_hours)}</HealthChip>}</Td>
                          <Td>{d.avg_to_ready_hours === null ? '—' : <HealthChip health={vsTarget(d.avg_to_ready_hours, d.avg_ready_target_hours)}>{hours(d.avg_to_ready_hours)}</HealthChip>}</Td>
                          <Td>{d.avg_delay_hours === null ? '—' : d.avg_delay_hours === 0 ? <span className="text-ink-3">None</span> : <HealthChip health="bad">+{hours(d.avg_delay_hours)}</HealthChip>}</Td>
                          <Td>{d.reopen_rate === null ? '—' : <HealthChip health={lowIsGood(d.reopen_rate)}>{percent(d.reopen_rate)}</HealthChip>}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </DataTable>
                </section>
              </>
            )}
          </>
        )}
      </div>)}
    </div>
  )
}

function MyAnalytics() {
  const [days, setDays] = useState(30)
  const me = useQuery({ queryKey: ['analytics', 'me', { days }], queryFn: () => analyticsApi.me({ days }) })
  const s = me.data?.summary
  const p = me.data?.previous
  return (
    <div className="space-y-6">
      <Header title="My analytics" subtitle="Only you can see these numbers." days={days} setDays={setDays} />
      {me.error ? <ErrorState error={me.error} onRetry={() => me.refetch()} /> : (
        <>
          <KpiGrid loading={!me.data}>
            {me.data && s && (
              <>
                <Kpi icon={Bug} label="On my plate" value={s.open_now} compare={<p className={`text-xs ${s.overdue_now ? 'font-semibold text-[var(--viz-rose)]' : 'text-ink-2'}`}>{s.overdue_now ? `${s.overdue_now} overdue` : `${s.in_progress_now} in progress, none overdue`}</p>} visual={<Detail label="Up for grabs in my projects" value={me.data.available_to_pick_up} />} />
                <Kpi
                  icon={Target} label="On-time rate" value={<span className={HEALTH_TEXT[highIsGood(s.on_time_rate)]}>{percent(s.on_time_rate)}</span>}
                  compare={<Compare now={s.on_time_rate === null ? null : s.on_time_rate * 100} before={p?.on_time_rate == null ? p?.on_time_rate : p.on_time_rate * 100} goodWhen="up" show={(n) => `${Math.round(n)}%`} />}
                  visual={<Detail label="Sent to QA" value={s.sent_to_qa} />}
                />
                <Kpi
                  icon={Timer} label="Time to ready" value={<span className={HEALTH_TEXT[vsTarget(s.avg_to_ready_hours, s.avg_ready_target_hours)]}>{hours(s.avg_to_ready_hours)}</span>}
                  compare={<Compare now={s.avg_to_ready_hours} before={p?.avg_to_ready_hours} goodWhen="down" show={hours} />}
                  visual={<Detail label="Average target" value={hours(s.avg_ready_target_hours)} />}
                />
                <Kpi icon={RotateCcw} label="Reopen rate" value={<span className={HEALTH_TEXT[lowIsGood(s.reopen_rate)]}>{percent(s.reopen_rate)}</span>} compare={<p className="text-xs text-ink-2">{s.reopened} sent back by QA</p>} visual={<Spark id="m-clo" data={me.data.trend.map((x) => x.closed)} color={CHART.closed} />} />
              </>
            )}
          </KpiGrid>
          {me.data && (
            <>
              <OverduePanel items={me.data.overdue_items} mine />
              <VolumeChart data={me.data.trend} days={days} title="My bugs" />
              <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                <PriorityChart data={me.data.by_priority} />
                <StatusChart data={me.data.by_status} title="My open bugs by status" />
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
