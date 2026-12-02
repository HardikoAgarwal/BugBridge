import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { Avatar } from '@/components/ds/Avatar'
import { Chip } from '@/components/ds'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { errorMessage } from '@/lib/api'
import { ticketsApi, type AssigneeInput } from '@/lib/endpoints'
import type { Assignee, Ticket, UserBrief } from '@/lib/types'
import { cn } from '@/lib/utils'

const SUGGESTED_LABELS = ['Frontend', 'Backend', 'Mobile', 'API', 'Database', 'DevOps']

/** Who is on a ticket, with each person's part. `compact` shows overlapping avatars for table rows. */
export function AssigneeStack({ assignees, meId, compact = false }: { assignees: Assignee[]; meId?: number; compact?: boolean }) {
  if (!assignees.length) return <span className="text-sm text-ink-3">Unassigned</span>
  if (compact) {
    const first = assignees[0]
    return (
      <div className="flex items-center gap-2" title={assignees.map((a) => a.user.full_name + (a.label ? ` (${a.label})` : '')).join(', ')}>
        <div className="flex -space-x-2">
          {assignees.slice(0, 3).map((a) => (
            <Avatar key={a.user.id} name={a.user.full_name} size="sm" />
          ))}
        </div>
        <span className="truncate text-sm">
          {assignees.length === 1 ? (first.user.id === meId ? 'You' : first.user.full_name) : `${assignees.length} people`}
        </span>
      </div>
    )
  }
  return (
    <ul className="space-y-2">
      {assignees.map((a) => (
        <li key={a.user.id} className="flex items-center gap-2.5">
          <Avatar name={a.user.full_name} size="sm" />
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{a.user.id === meId ? `${a.user.full_name} (you)` : a.user.full_name}</span>
          {a.label && <Chip size="sm">{a.label}</Chip>}
          {a.part_done_at && <Chip tone="green" size="sm" icon={Check}>Ready</Chip>}
        </li>
      ))}
    </ul>
  )
}

/** Tick the developers who should work on a ticket and optionally name each one's part (Frontend, Backend…). */
export function AssigneePicker({ members, value, onChange, stacked = false }: { members: UserBrief[]; value: AssigneeInput[]; onChange: (v: AssigneeInput[]) => void; stacked?: boolean }) {
  const listId = useId()
  const byUser = new Map(value.map((v) => [v.user, v]))
  const toggle = (u: UserBrief) => onChange(byUser.has(u.id) ? value.filter((v) => v.user !== u.id) : [...value, { user: u.id, label: '' }])
  const relabel = (id: number, label: string) => onChange(value.map((v) => (v.user === id ? { ...v, label } : v)))

  if (!members.length) return <p className="text-sm text-ink-3">This project has no developers yet. Add some under Projects.</p>
  return (
    <div className="space-y-2">
      <datalist id={listId}>{SUGGESTED_LABELS.map((l) => <option key={l} value={l} />)}</datalist>
      {members.map((m) => {
        const picked = byUser.get(m.id)
        return (
          <div key={m.id} className={cn('flex gap-3 rounded-control border p-2.5 transition-colors', stacked ? 'flex-col' : 'items-center', picked ? 'border-brand bg-sunken' : 'border-line bg-surface')}>
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
              <input type="checkbox" className="size-4 accent-[var(--brand)]" checked={!!picked} onChange={() => toggle(m)} />
              <Avatar name={m.full_name} size="sm" />
              <span className="truncate text-sm font-medium">{m.full_name}</span>
            </label>
            {picked && (
              <Input
                aria-label={`Part for ${m.full_name}`}
                list={listId}
                value={picked.label}
                maxLength={40}
                onChange={(e) => relabel(m.id, e.target.value)}
                placeholder="Their part, e.g. Backend"
                className={cn('h-8', stacked ? 'w-full' : 'w-44')}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

/** QA: change who is on an existing ticket. Saving an empty selection returns it to the pool. */
export function AssignDialog({ ticket, members, onClose }: { ticket: Ticket | null; members: UserBrief[]; onClose: () => void }) {
  return (
    <Dialog open={!!ticket} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">{ticket && <AssignForm key={ticket.id} ticket={ticket} members={members} onClose={onClose} />}</DialogContent>
    </Dialog>
  )
}

function AssignForm({ ticket, members, onClose }: { ticket: Ticket; members: UserBrief[]; onClose: () => void }) {
  const qc = useQueryClient()
  const [value, setValue] = useState<AssigneeInput[]>(ticket.assignees.map((a) => ({ user: a.user.id, label: a.label })))
  const save = useMutation({
    mutationFn: () => ticketsApi.assign(ticket.id, value.map((v) => ({ ...v, label: v.label.trim() }))),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tickets'] })
      qc.invalidateQueries({ queryKey: ['projects'] })
      toast.success(value.length ? 'Assignees updated' : `${ticket.key} returned to the pool`)
      onClose()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate() }
  return (
    <form onSubmit={submit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>Assign {ticket.key}</DialogTitle>
        <DialogDescription>Pick one or more developers. With several, each marks their own part ready and the ticket goes to QA when all are done.</DialogDescription>
      </DialogHeader>
      <AssigneePicker members={members} value={value} onChange={setValue} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : value.length ? 'Save' : 'Return to pool'}</Button>
      </DialogFooter>
    </form>
  )
}
