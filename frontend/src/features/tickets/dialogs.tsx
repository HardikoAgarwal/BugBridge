import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { Dropdown } from '@/components/Dropdown'
import { Field } from '@/features/auth/fields'
import { errorMessage } from '@/lib/api'
import { ticketsApi } from '@/lib/endpoints'
import type { ApprovalKind, Ticket } from '@/lib/types'

/** Asks for a written reason, then runs `onSubmit`. Used for reopen, release, decline and similar. */
export function ReasonDialog({ open, title, description, label, confirmLabel, destructive, optional, onSubmit, onClose }: {
  open: boolean; title: string; description?: string; label: string; confirmLabel: string; destructive?: boolean; optional?: boolean
  onSubmit: (reason: string) => Promise<unknown>; onClose: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">{open && <ReasonForm {...{ title, description, label, confirmLabel, destructive, optional, onSubmit, onClose }} />}</DialogContent>
    </Dialog>
  )
}

function ReasonForm({ title, description, label, confirmLabel, destructive, optional, onSubmit, onClose }: Omit<Parameters<typeof ReasonDialog>[0], 'open'>) {
  const [reason, setReason] = useState('')
  const run = useMutation({ mutationFn: () => onSubmit(reason.trim()), onSuccess: onClose, onError: (e) => toast.error(errorMessage(e)) })
  const submit = (e: FormEvent) => { e.preventDefault(); run.mutate() }
  return (
    <form onSubmit={submit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>
      <Field label={label} optional={optional}>{(p) => <Textarea {...p} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required={!optional} autoFocus />}</Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant={destructive ? 'destructive' : 'default'} disabled={run.isPending || (!optional && !reason.trim())}>{run.isPending ? 'Working…' : confirmLabel}</Button>
      </DialogFooter>
    </form>
  )
}

const KIND_HELP: Record<ApprovalKind, string> = {
  WONT_FIX: "It's intended behaviour or not worth fixing.",
  DUPLICATE: 'Another ticket already covers this.',
  NEEDS_INFO: 'You need more detail from QA before you can continue.',
}
const KIND_LABEL: Record<ApprovalKind, string> = { WONT_FIX: "Won't fix", DUPLICATE: 'Duplicate', NEEDS_INFO: 'Needs more info' }

/** A developer asks QA to close the ticket as won't fix / duplicate, or to supply more information. */
export function ApprovalRequestDialog({ ticket, open, onClose }: { ticket: Ticket; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">{open && <RequestForm ticket={ticket} onClose={onClose} />}</DialogContent>
    </Dialog>
  )
}

function RequestForm({ ticket, onClose }: { ticket: Ticket; onClose: () => void }) {
  const qc = useQueryClient()
  const [kind, setKind] = useState<ApprovalKind>('WONT_FIX')
  const [reason, setReason] = useState('')
  const [original, setOriginal] = useState<number | ''>('')
  const siblings = useQuery({ queryKey: ['tickets', 'siblings', ticket.project.id], queryFn: () => ticketsApi.list({ project: ticket.project.id, page_size: 100 }), enabled: kind === 'DUPLICATE' })
  const send = useMutation({
    mutationFn: () => ticketsApi.requestApproval(ticket.id, { kind, reason: reason.trim(), duplicate_of: kind === 'DUPLICATE' ? (original || null) : null }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['tickets'] }); toast.success('Request sent to QA'); onClose() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const submit = (e: FormEvent) => { e.preventDefault(); send.mutate() }
  return (
    <form onSubmit={submit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>Ask QA for a decision</DialogTitle>
        <DialogDescription>QA reviews your request. Nothing changes on the ticket until they approve.</DialogDescription>
      </DialogHeader>
      <Field label="What are you asking for?" hint={KIND_HELP[kind]}>
        {(p) => <Dropdown {...p} value={kind} onChange={(v) => v && setKind(v)} options={(Object.keys(KIND_LABEL) as ApprovalKind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))} />}
      </Field>
      {kind === 'DUPLICATE' && (
        <Field label="Original ticket">
          {(p) => (
            <Dropdown
              {...p} value={original === '' ? null : original} onChange={(v) => setOriginal(v ?? '')} placeholder="Choose the ticket this duplicates…"
              options={(siblings.data?.results ?? []).filter((t) => t.id !== ticket.id).map((t) => ({ value: t.id, label: t.key, hint: t.title }))}
            />
          )}
        </Field>
      )}
      <Field label="Why?">{(p) => <Textarea {...p} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required />}</Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={send.isPending || !reason.trim() || (kind === 'DUPLICATE' && !original)}>{send.isPending ? 'Sending…' : 'Send to QA'}</Button>
      </DialogFooter>
    </form>
  )
}
