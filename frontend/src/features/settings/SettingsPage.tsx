import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Clock, type LucideIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { ErrorState, Panel, Skeleton } from '@/components/ds'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { FormAlert } from '@/features/auth/fields'
import { PriorityChip } from '@/features/tickets/meta'
import { errorMessage } from '@/lib/api'
import { settingsApi } from '@/lib/endpoints'
import { relativeTime } from '@/lib/format'
import type { Preferences, Priority } from '@/lib/types'

const PRIORITIES: Priority[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']
type Targets = Record<Priority, string>
const toText = (t: Record<Priority, number>): Targets => Object.fromEntries(PRIORITIES.map((p) => [p, String(t[p])])) as Targets
const toNumbers = (t: Targets) => Object.fromEntries(PRIORITIES.map((p) => [p, Number(t[p])])) as Record<Priority, number>

function Card({ icon: Icon, title, description, children }: { icon: LucideIcon; title: string; description: string; children: ReactNode }) {
  return (
    <Panel as="section" className="overflow-hidden">
      <header className="flex items-center gap-3.5 border-b border-line px-5 py-4 sm:px-6">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-violet-soft text-violet ring-1 ring-violet/20 ring-inset" aria-hidden><Icon className="size-5" /></span>
        <div className="min-w-0">
          <h2 className="text-base leading-6 font-semibold tracking-tight text-ink">{title}</h2>
          <p className="text-[13px] leading-5 text-ink-2">{description}</p>
        </div>
      </header>
      <div className="p-5 sm:p-6">{children}</div>
    </Panel>
  )
}

function Hours({ id, label, value, onChange, dayHours, disabled }: { id: string; label: string; value: string; onChange: (v: string) => void; dayHours: number; disabled?: boolean }) {
  const n = Number(value)
  const days = n >= dayHours ? ` ≈ ${(n / dayHours).toFixed(n % dayHours === 0 ? 0 : 1)} working ${n / dayHours === 1 ? 'day' : 'days'}` : ''
  return (
    <div>
      <label htmlFor={id} className="sr-only">{label}</label>
      <div className="relative">
        <Input id={id} type="number" inputMode="decimal" min={0.25} step={0.5} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="h-11 pr-9 text-base tabular-nums" />
        <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-sm text-ink-3" aria-hidden>h</span>
      </div>
      <p className="mt-1 h-4 text-xs text-ink-3">{days}</p>
    </div>
  )
}

/** Team-wide settings QA and super admins can change: how long bugs are allowed to take, and when Slack should nudge. */
export function SettingsPage() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['settings'], queryFn: settingsApi.get })
  const [pickup, setPickup] = useState<Targets | null>(null)
  const [ready, setReady] = useState<Targets | null>(null)
  const [overdue, setOverdue] = useState(true)
  const [unassigned, setUnassigned] = useState(true)
  const [after, setAfter] = useState('9')
  const [error, setError] = useState<string | null>(null)
  const [loadedAt, setLoadedAt] = useState<string | null>(null)

  const load = (p: Preferences) => {
    setPickup(toText(p.pickup_targets)); setReady(toText(p.ready_targets)); setOverdue(p.remind_overdue); setUnassigned(p.remind_unassigned); setAfter(String(p.unassigned_after_hours))
  }
  // Fill the form when settings first arrive, and again whenever the saved version changes.
  if (q.data && loadedAt !== q.data.updated_at) {
    setLoadedAt(q.data.updated_at)
    load(q.data)
  }

  const save = useMutation({
    mutationFn: () => settingsApi.update({ pickup_targets: toNumbers(pickup!), ready_targets: toNumbers(ready!), remind_overdue: overdue, remind_unassigned: unassigned, unassigned_after_hours: Number(after) }),
    onSuccess: (p) => { qc.setQueryData(['settings'], p); qc.invalidateQueries({ queryKey: ['analytics'] }); setError(null); toast.success('Settings saved') },
    onError: (e) => setError(errorMessage(e)),
  })

  if (q.isLoading || !pickup || !ready) return <div className="space-y-6"><Skeleton className="h-80 rounded-panel" /><Skeleton className="h-48 rounded-panel" /></div>
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const p = q.data!
  const dayHours = Math.max(1, p.working_hours.end - p.working_hours.start)
  const dirty = JSON.stringify([toNumbers(pickup), toNumbers(ready), overdue, unassigned, Number(after)]) !== JSON.stringify([p.pickup_targets, p.ready_targets, p.remind_overdue, p.remind_unassigned, p.unassigned_after_hours])

  return (
    <div className="space-y-6">
      <FormAlert message={error} />

      <Card icon={Clock} title="Response targets" description={`Hours a bug may take, counted in working time (${dayHours}-hour days). Inside the target shows green, up to 25% over amber, beyond that red.`}>
        <div className="grid grid-cols-[7.5rem_1fr_1fr] items-end gap-x-5 gap-y-6 max-sm:grid-cols-[6rem_1fr_1fr]">
          <span aria-hidden />
          <div><p className="text-[13px] font-semibold text-ink">Pick up within</p><p className="text-xs text-ink-3">Report until someone owns it</p></div>
          <div><p className="text-[13px] font-semibold text-ink">Hand to QA within</p><p className="text-xs text-ink-3">Assigned until their part is ready</p></div>
          {PRIORITIES.map((pr) => (
            <div key={pr} className="contents">
              <div className="flex h-11 items-center self-start pt-0.5"><PriorityChip priority={pr} size="md" /></div>
              <Hours id={`pickup-${pr}`} label={`Pick up within, ${pr.toLowerCase()} priority`} value={pickup[pr]} onChange={(v) => setPickup({ ...pickup, [pr]: v })} dayHours={dayHours} />
              <Hours id={`ready-${pr}`} label={`Hand to QA within, ${pr.toLowerCase()} priority`} value={ready[pr]} onChange={(v) => setReady({ ...ready, [pr]: v })} dayHours={dayHours} />
            </div>
          ))}
        </div>
      </Card>

      <Card icon={Bell} title="Reminders" description="Slack messages sent once per bug, in the project's channel. Projects without Slack connected are skipped.">
        <ul className="space-y-8">
          <li className="flex items-start justify-between gap-6">
            <label htmlFor="remind-overdue" className="min-w-0">
              <span className="block text-[15px] font-medium text-ink">Remind when a bug is overdue</span>
              <span className="mt-0.5 block text-[13px] text-ink-3">Tags the developer once a bug passes its hand-to-QA target. It can fire again if QA reopens the bug.</span>
            </label>
            <Switch id="remind-overdue" checked={overdue} onCheckedChange={setOverdue} className="mt-0.5 shrink-0" />
          </li>
          <li className="flex items-start justify-between gap-6">
            <div className="min-w-0">
              <label htmlFor="remind-unassigned" className="block">
                <span className="block text-[15px] font-medium text-ink">Remind when a bug has no owner</span>
                <span className="mt-0.5 block text-[13px] text-ink-3">Posts in the channel when a bug sits unassigned, so someone picks it up.</span>
              </label>
              <div className={`mt-3 flex items-center gap-2.5 text-sm text-ink-2 transition-opacity ${unassigned ? '' : 'opacity-50'}`}>
                <label htmlFor="after-hours">Remind after</label>
                <div className="relative w-24">
                  <Input id="after-hours" type="number" min={0.5} step={0.5} value={after} disabled={!unassigned} onChange={(e) => setAfter(e.target.value)} className="h-10 pr-8 tabular-nums" />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-3" aria-hidden>h</span>
                </div>
                <span>without an owner</span>
              </div>
            </div>
            <Switch id="remind-unassigned" checked={unassigned} onCheckedChange={setUnassigned} className="mt-0.5 shrink-0" />
          </li>
        </ul>
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-3">
        <p className="mr-auto text-[13px] text-ink-3">{p.updated_by_name ? `Last changed by ${p.updated_by_name}, ${relativeTime(p.updated_at)}.` : 'Using the defaults.'}</p>
        <Button type="button" variant="outline" disabled={!dirty || save.isPending} onClick={() => { load(p); setError(null) }}>Discard changes</Button>
        <Button type="button" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save settings'}</Button>
      </div>
    </div>
  )
}
