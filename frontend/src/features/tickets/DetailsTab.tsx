import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { FileText, ListOrdered, Paperclip, Target, XCircle } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog, type ConfirmOptions } from '@/components/ConfirmDialog'
import { Chip, Panel } from '@/components/ds'
import { errorMessage } from '@/lib/api'
import { ticketsApi } from '@/lib/endpoints'
import { relativeTime } from '@/lib/format'
import type { Attachment, Ticket } from '@/lib/types'

import { FileGrid } from './FileGrid'
import { Part } from './parts'

const Prose = ({ text, empty }: { text: string; empty: string }) =>
  text ? <p className="text-[17px] leading-8 whitespace-pre-wrap [overflow-wrap:anywhere] text-ink">{text}</p> : <p className="text-[15px] text-ink-3 italic">{empty}</p>

/**
 * The bug's story, top to bottom at full width: the description, the files straight after it (so a screenshot sits next to what it shows), the steps,
 * and expected beside actual. Who is on it, where it happened and who reported it are in the header above, not repeated here.
 */
export function DetailsTab({ ticket: t, files, frozen, qa, meId, onFilesChanged }: { ticket: Ticket; files: Attachment[]; frozen: boolean; qa: boolean; meId?: number; onFilesChanged: () => void }) {
  const [confirm, setConfirm] = useState<ConfirmOptions | null>(null)
  const approvals = useQuery({ queryKey: ['tickets', 'approvals', t.id, t.updated_at], queryFn: () => ticketsApi.approvals(t.id) })
  const upload = useMutation({
    mutationFn: (list: File[]) => ticketsApi.attach(t.id, list),
    onSuccess: () => { onFilesChanged(); toast.success('Files attached') },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const remove = useMutation({
    mutationFn: (f: Attachment) => ticketsApi.deleteAttachment(t.id, f.id),
    onSuccess: () => { onFilesChanged(); toast.success('File removed') },
    onError: (e) => toast.error(errorMessage(e)),
  })
  // QA can remove any file; everyone else only the ones they added.
  const canRemove = (f: Attachment) => !frozen && (qa || f.uploaded_by?.id === meId)

  return (
    <Panel className="space-y-9 p-6 sm:p-8">
      <Part title="Description" icon={<FileText className="size-4" aria-hidden />}><Prose text={t.description} empty="No description." /></Part>

      <Part title="Files" icon={<Paperclip className="size-4" aria-hidden />} aside={<span className="text-xs font-medium text-ink-3">{files.length} {files.length === 1 ? 'file' : 'files'}</span>}>
        <FileGrid
          label="Files" busy={upload.isPending} disabled={frozen} onAdd={frozen ? undefined : (list) => upload.mutate(list.slice(0, 5))}
          items={files.map((f) => ({
            key: f.id, name: f.original_name, size: f.size, image: f.content_type.startsWith('image/'), src: f.url, href: f.url,
            onRemove: canRemove(f) ? () => setConfirm({ title: 'Remove this file?', description: <>“{f.original_name}” is deleted from this bug for everyone. This can’t be undone.</>, confirmLabel: 'Remove file', destructive: true, onConfirm: () => remove.mutate(f) }) : undefined,
          }))}
        />
      </Part>

      <Part title="Steps to reproduce" icon={<ListOrdered className="size-4" aria-hidden />}><Prose text={t.steps_to_reproduce} empty="No steps were given." /></Part>

      <section className="grid gap-9 md:grid-cols-2 md:gap-10">
        <Part title="Expected" icon={<Target className="size-4 text-[var(--viz-mint)]" aria-hidden />}><Prose text={t.expected_result} empty="Not described." /></Part>
        <Part title="Actual" icon={<XCircle className="size-4 text-[var(--viz-rose)]" aria-hidden />}><Prose text={t.actual_result} empty="Not described." /></Part>
      </section>

      {(approvals.data?.length ?? 0) > 0 && (
        <Part title="Requests to QA">
          <ul className="space-y-3">
            {approvals.data!.map((a) => (
              <li key={a.id} className="rounded-control bg-surface-2 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Chip tone={a.state === 'APPROVED' ? 'green' : a.state === 'REJECTED' ? 'red' : 'amber'} size="sm">{a.state === 'PENDING' ? 'Waiting' : a.state === 'APPROVED' ? 'Approved' : 'Declined'}</Chip>
                  <span className="text-sm font-semibold">{a.kind_label}{a.duplicate_of_key ? ` of ${a.duplicate_of_key}` : ''}</span>
                  <span className="ml-auto text-xs text-ink-3">{a.requested_by?.full_name} · {relativeTime(a.created_at)}</span>
                </div>
                <p className="mt-1.5 text-sm text-ink-2">“{a.reason}”</p>
                {a.decision_note && <p className="mt-1.5 border-l-2 border-line-strong pl-3 text-sm text-ink-2">{a.decided_by?.full_name}: {a.decision_note}</p>}
              </li>
            ))}
          </ul>
        </Part>
      )}
      <ConfirmDialog options={confirm} onClose={() => setConfirm(null)} />
    </Panel>
  )
}
