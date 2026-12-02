import { FileText, ImageIcon, Loader2, Plus, Trash2, Upload } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'

import { formatBytes } from '@/lib/format'
import { cn } from '@/lib/utils'

export interface FileItem {
  key: string | number
  name: string
  size: number
  image: boolean
  /** Thumbnail source for images. */
  src?: string
  /** Where clicking opens the file (uploaded files). */
  href?: string
  /** When present, the tile shows a Remove button. */
  onRemove?: () => void
}

const ACCEPT = 'image/*,video/*,.pdf,.txt,.json'

/**
 * A bug's files as a gallery: a thumbnail tile per file and a dashed "Add files" tile at the end. Files can be dropped anywhere on it. With no files
 * it is one wide drop area instead. It only hands new files to `onAdd`; the caller uploads at once (the bug page) or keeps them until the bug is
 * reported (the editor).
 */
export function FileGrid({ items, onAdd, busy, disabled, label = 'Files' }: { items: FileItem[]; onAdd?: (files: File[]) => void; busy?: boolean; disabled?: boolean; label?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const canAdd = !!onAdd && !disabled && !busy
  const pick = () => canAdd && input.current?.click()
  const drop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    if (canAdd) onAdd!(Array.from(e.dataTransfer.files))
  }
  const drag = { onDragOver: (e: DragEvent) => { e.preventDefault(); if (canAdd) setOver(true) }, onDragLeave: () => setOver(false), onDrop: drop }
  const hidden = onAdd && (
    <input ref={input} type="file" multiple hidden tabIndex={-1} accept={ACCEPT} aria-label={`Choose ${label.toLowerCase()} to upload`} onChange={(e) => { const list = Array.from(e.target.files ?? []); e.target.value = ''; if (list.length) onAdd(list) }} />
  )

  if (!items.length) {
    if (!onAdd) return <p className="text-sm text-ink-3">No files attached.</p>
    return (
      <div
        role="button" tabIndex={canAdd ? 0 : -1} aria-disabled={!canAdd} aria-label={`${label}: drop files here or press Enter to choose`} onClick={pick} {...drag}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && canAdd) { e.preventDefault(); pick() } }}
        className={cn('flex cursor-pointer flex-col items-center gap-1 rounded-panel border-2 border-dashed px-6 py-8 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet', over ? 'border-violet bg-violet-soft' : 'border-line-strong bg-surface-2 hover:border-violet/60', !canAdd && 'pointer-events-none opacity-60')}
      >
        <span className="mb-1 flex size-11 items-center justify-center rounded-panel bg-surface text-ink-2 ring-1 ring-line ring-inset" aria-hidden>{busy ? <Loader2 className="size-5 animate-spin" /> : <Upload className="size-5" />}</span>
        <span className="text-[15px] font-semibold text-ink">{busy ? 'Uploading…' : over ? 'Drop to add' : <>Drop files here, or <span className="text-violet underline underline-offset-2">browse</span></>}</span>
        <span className="text-[13px] text-ink-3">Images, video, PDF, text or JSON. Up to 5 files, 10 MB each.</span>
        {hidden}
      </div>
    )
  }

  return (
    <div {...drag} className={cn('rounded-panel transition-colors', over && 'bg-violet-soft ring-2 ring-violet ring-offset-4 ring-offset-surface')}>
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label={label}>
        {items.map((f) => {
          const body = (
            <>
              {f.image && f.src ? (
                <img src={f.src} alt="" className="aspect-video w-full object-cover" />
              ) : (
                <span className="flex aspect-video w-full items-center justify-center bg-sunken text-ink-3">{f.image ? <ImageIcon className="size-8" aria-hidden /> : <FileText className="size-8" aria-hidden />}</span>
              )}
              <span className="block min-w-0 px-3 py-2">
                <span className="block truncate text-[13px] font-medium text-ink group-hover:underline">{f.name}</span>
                <span className="block text-xs text-ink-3">{formatBytes(f.size)}</span>
              </span>
            </>
          )
          return (
            <li key={f.key} className="group relative overflow-hidden rounded-panel border border-line bg-surface transition-colors hover:border-line-strong">
              {f.href ? <a href={f.href} target="_blank" rel="noreferrer" aria-label={`Open ${f.name}, ${formatBytes(f.size)}`} className="block">{body}</a> : <div>{body}</div>}
              {f.onRemove && (
                <button
                  type="button" onClick={f.onRemove} aria-label={`Remove ${f.name}`} title="Remove"
                  className="absolute top-2 right-2 inline-flex h-8 items-center gap-1.5 rounded-control border border-line-strong bg-surface px-2.5 text-xs font-semibold text-ink shadow-card transition-colors hover:border-rose-line hover:bg-rose hover:text-rose-ink focus-visible:outline-2 focus-visible:outline-violet"
                >
                  <Trash2 className="size-3.5" aria-hidden /> Remove
                </button>
              )}
            </li>
          )
        })}
        {onAdd && (
          <li>
            <button
              type="button" onClick={pick} disabled={!canAdd} aria-label={`Add ${label.toLowerCase()}`}
              className="flex aspect-video h-full min-h-28 w-full flex-col items-center justify-center gap-1.5 rounded-panel border-2 border-dashed border-line-strong bg-surface-2 text-ink-2 transition-colors hover:border-violet/60 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet disabled:opacity-60"
            >
              {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Plus className="size-5" aria-hidden />}
              <span className="text-sm font-semibold">{busy ? 'Uploading…' : 'Add files'}</span>
            </button>
          </li>
        )}
      </ul>
      {hidden}
    </div>
  )
}
