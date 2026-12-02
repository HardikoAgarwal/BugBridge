import type { ReactNode } from 'react'

/** A part of the bug's story: a small heading, then its content at full width. Parts are separated by space, never by lines. */
export function Part({ title, icon, aside, children }: { title: string; icon?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2.5 text-xl leading-7 font-semibold tracking-tight text-ink">
          {icon && <span className="flex size-7 items-center justify-center rounded-control bg-sunken text-ink-2" aria-hidden>{icon}</span>}
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  )
}
