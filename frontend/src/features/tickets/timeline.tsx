import { Download, FileText, ImageIcon } from 'lucide-react'

import { formatBytes } from '@/lib/format'
import { cn } from '@/lib/utils'
import { STATUS_LABEL, type Attachment, type TicketStatus } from '@/lib/types'

type Data = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

const names = (list: unknown) => (Array.isArray(list) ? list.map((p: { name: string; label?: string }) => p.name + (p.label ? ` (${p.label})` : '')).join(', ') : '')
const status = (s: unknown) => STATUS_LABEL[s as TicketStatus] ?? String(s)

/** One plain-English line for a history entry, plus an optional quoted detail (a reason or note). */
export function describeActivity(kind: string, d: Data): { text: string; detail?: string } {
  switch (kind) {
    case 'CREATED': return { text: 'reported this bug' }
    case 'ASSIGNED': return { text: d.added?.length ? `assigned ${names(d.added)}` : 'updated the assignees', detail: d.removed?.length ? `Removed ${names(d.removed)}` : undefined }
    case 'UNASSIGNED': return { text: d.removed?.length ? `took ${names(d.removed)} off this ticket` : 'returned this to the pool', detail: d.reason }
    case 'PICKED_UP': return { text: 'picked this up' }
    case 'RELEASED': return { text: 'released this ticket', detail: d.reason }
    case 'EDITED': return { text: `edited ${(d.fields as string[] | undefined)?.join(', ').replaceAll('_', ' ') ?? 'details'}` }
    case 'STATUS_CHANGED': return { text: `moved this from ${status(d.from)} to ${status(d.to)}`, detail: d.reason }
    case 'PART_READY': return { text: `marked ${d.label ? `their ${d.label} part` : 'their part'} ready for QA` }
    case 'APPROVAL_REQUESTED': return { text: `asked to mark this ${d.kind_label}${d.duplicate_key ? ` of ${d.duplicate_key}` : ''}`, detail: d.reason }
    case 'APPROVAL_DECIDED': return { text: `${d.approved ? 'approved' : 'declined'} the ${d.kind_label} request`, detail: d.note }
    case 'DETACHED': return { text: `removed ${(d.names as string[] | undefined)?.join(', ') ?? 'a file'}` }
    case 'ATTACHED': return { text: `attached ${(d.names as string[] | undefined)?.join(', ') ?? 'files'}` }
    default: return { text: kind.toLowerCase() }
  }
}

export function AttachmentList({ items }: { items: Attachment[] }) {
  if (!items.length) return null
  return (
    <ul className="mt-3 flex flex-wrap gap-2" aria-label={`${items.length} attachment${items.length > 1 ? 's' : ''}`}>
      {items.map((a) => {
        const image = a.content_type.startsWith('image/')
        const Icon = image ? ImageIcon : FileText
        return (
          <li key={a.id} className="max-w-full min-w-0">
            <a
              href={a.url} target="_blank" rel="noreferrer" aria-label={`Open ${a.original_name}, ${formatBytes(a.size)}`}
              className="group flex max-w-full items-center gap-2.5 rounded-control border border-line bg-surface py-1.5 pr-3 pl-1.5 text-left text-xs transition-colors hover:border-line-strong hover:bg-surface-2"
            >
              {image ? (
                <img src={a.url} alt="" className="size-9 shrink-0 rounded-chip object-cover" />
              ) : (
                <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-chip bg-rose text-rose-ink')}><Icon className="size-4" aria-hidden /></span>
              )}
              <span className="min-w-0">
                <span className="block max-w-44 truncate font-medium text-ink">{a.original_name}</span>
                <span className="text-ink-3">{formatBytes(a.size)}</span>
              </span>
              <Download className="size-4 text-ink-3 group-hover:text-ink" aria-hidden />
            </a>
          </li>
        )
      })}
    </ul>
  )
}
