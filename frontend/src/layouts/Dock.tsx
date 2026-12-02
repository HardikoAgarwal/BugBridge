import { PanelLeftClose, PanelLeftOpen, type LucideIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { BRAND_NAME, BrandMark } from '@/features/auth/BrandMark'
import { cn } from '@/lib/utils'

import { UserMenu } from './UserMenu'

export interface DockItem {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
  children?: { to: string; label: string }[]
}

const PIN_KEY = 'bugbridge.dock.pinned'
function usePinned() {
  const [pinned, setPinned] = useState(() => {
    try { return localStorage.getItem(PIN_KEY) === '1' } catch { return false }
  })
  const toggle = () =>
    setPinned((p) => {
      try { localStorage.setItem(PIN_KEY, p ? '0' : '1') } catch { /* ignore */ }
      return !p
    })
  return [pinned, toggle] as const
}

/* Labels live in the DOM always (screen readers); they are only hidden visually while the dock is collapsed. */
const OPEN = 'group-hover/dock:opacity-100 group-data-[force=true]/dock:opacity-100 group-has-[:focus-visible,[data-state=open]]/dock:opacity-100 group-data-[pinned=true]/dock:opacity-100'
const LABEL = `min-w-0 truncate whitespace-nowrap opacity-0 transition-opacity duration-150 ${OPEN}`
const ROW = 'flex h-10 w-full items-center gap-3 rounded-control px-[13.5px] text-sm font-medium transition-colors'

function isActive(item: DockItem, pathname: string) {
  const path = pathname.replace(/\/+$/, '') || '/'
  return path === item.to || (!item.end && path.startsWith(`${item.to}/`))
}

/**
 * A row with sub-pages (Settings and its tabs). The row opens the first tab; the tabs are listed under it while the sidebar is open, hung off a thin
 * line that is dark down to the current tab, as in Bookleaf. The collapsed rail shows just the parent icon.
 */
function Group({ item, pathname }: { item: DockItem; pathname: string }) {
  const kids = item.children ?? []
  const active = pathname === item.to || pathname.startsWith(`${item.to}/`)
  const current = kids.findIndex((c) => pathname === c.to || pathname.startsWith(`${c.to}/`))
  return (
    <div>
      <Link to={kids[0]?.to ?? item.to} aria-current={active ? 'page' : undefined} aria-label={item.label} className={cn(ROW, active ? 'bg-ink text-canvas' : 'text-ink-2 hover:bg-sunken hover:text-ink')}>
        <item.icon className="size-[18px] shrink-0" aria-hidden />
        <span className={cn(LABEL, 'flex-1')}>{item.label}</span>
      </Link>
      <ul className="mt-1 ml-[22px] hidden flex-col gap-1 group-hover/dock:flex group-data-[force=true]/dock:flex group-has-[:focus-visible,[data-state=open]]/dock:flex group-data-[pinned=true]/dock:flex">
        {kids.map((c, i) => {
          const last = i === kids.length - 1
          const here = i === current
          const reached = current >= 0 && i <= current
          const passed = current >= 0 && i < current
          return (
            <li key={c.to} className="relative pl-4">
              {last ? (
                <span aria-hidden className={cn('absolute top-0 left-0 h-[18px] w-4 rounded-bl-[10px] border-b border-l transition-colors', here ? 'border-ink' : 'border-line-strong')} />
              ) : (
                <>
                  <span aria-hidden className={cn('absolute top-0 left-0 h-[18px] w-px transition-colors', reached ? 'bg-ink' : 'bg-line-strong')} />
                  <span aria-hidden className={cn('absolute top-[18px] -bottom-1 left-0 w-px transition-colors', passed ? 'bg-ink' : 'bg-line-strong')} />
                  <span aria-hidden className={cn('absolute top-[18px] left-0 h-px w-4 transition-colors', here ? 'bg-ink' : 'bg-line-strong')} />
                </>
              )}
              <Link to={c.to} aria-current={here ? 'page' : undefined} className={cn(ROW, 'h-9 text-[13px]', here ? 'bg-sunken font-semibold text-ink' : 'text-ink-2 hover:bg-sunken hover:text-ink')}>
                <span className={cn(LABEL, 'flex-1')}>{c.label}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Row({ item, pathname }: { item: DockItem; pathname: string }) {
  if (item.children) return <Group item={item} pathname={pathname} />
  const active = isActive(item, pathname)
  return (
    <Link to={item.to} aria-current={active ? 'page' : undefined} aria-label={item.label} className={cn(ROW, active ? 'bg-ink text-canvas' : 'text-ink-2 hover:bg-sunken hover:text-ink')}>
      <item.icon className="size-[18px] shrink-0" aria-hidden />
      <span className={cn(LABEL, 'flex-1')}>{item.label}</span>
    </Link>
  )
}

/**
 * Left dock, as in Bookleaf: a 64px icon rail that expands to a labelled panel on hover or keyboard focus, or stays open when pinned.
 * Expanding overlays the page (it never reflows content) unless pinned. The tab on its edge pins and unpins it; the choice is remembered.
 */
export function Dock({ items }: { items: DockItem[] }) {
  const [pinned, togglePinned] = usePinned()
  // `force` keeps the hover-opened sidebar open while the pointer moves from it onto the edge tab (the tab sits outside the sidebar).
  const [force, setForce] = useState(false)
  const tabRef = useRef<HTMLButtonElement>(null)
  const { pathname } = useLocation()
  return (
    <div className={cn('relative hidden shrink-0 transition-[width] duration-200 md:block', pinned ? 'w-[232px]' : 'w-16')}>
      <nav
        aria-label="Primary" data-pinned={pinned} data-force={force}
        onPointerLeave={(e) => setForce(e.relatedTarget === tabRef.current)} onPointerEnter={() => setForce(false)}
        className="peer/dock group/dock fixed inset-y-0 left-0 z-40 w-16 border-r border-line bg-surface transition-[width,box-shadow] duration-200 hover:w-[232px] hover:shadow-dock has-[:focus-visible,[data-state=open]]:w-[232px] has-[:focus-visible,[data-state=open]]:shadow-dock data-[pinned=true]:w-[232px] data-[force=true]:w-[232px] data-[force=true]:shadow-dock"
      >
        <div className="flex h-full w-full flex-col overflow-hidden px-[9px] pt-3 pb-6">
          <div className="flex h-[45px] items-center gap-3 px-[2.5px]">
            <BrandMark className="size-10 shrink-0" />
            <span className={cn(LABEL, 'text-[15px] font-semibold tracking-tight')}>{BRAND_NAME}</span>
          </div>
          <ul className="scroll-quiet mt-5 flex min-h-0 flex-1 flex-col gap-1 overflow-x-hidden overflow-y-auto">
            {items.map((it) => <li key={it.to}><Row item={it} pathname={pathname} /></li>)}
          </ul>
          <div className="mt-3 border-t border-line pt-3">
            <UserMenu variant="dock" className="h-[45px] rounded-[12px] p-[4.5px]" labelClassName={cn('opacity-0 transition-opacity duration-150', OPEN)} trailingClassName={cn('opacity-0 transition-opacity duration-150', OPEN)} />
          </div>
        </div>
      </nav>
      {/* a tab on the sidebar's right edge: flat where it meets the sidebar, rounded outside. It sits beside the sidebar, so pointing at it does not open the collapsed one */}
      <button
        ref={tabRef} type="button" onClick={togglePinned} data-force={force} onPointerLeave={() => setForce(false)} aria-pressed={pinned}
        aria-label={pinned ? 'Collapse the sidebar' : 'Keep the sidebar open'} title={pinned ? 'Collapse the sidebar' : 'Keep the sidebar open'}
        className={cn(
          'peer-hover/dock:left-[232px] peer-has-[:focus-visible,[data-state=open]]/dock:left-[232px] fixed bottom-6 z-30 hidden h-[45px] w-10 items-center justify-center rounded-r-full border border-l-0 border-line bg-surface pr-1 text-ink-2 transition-[left,color,background-color] duration-200 hover:bg-surface-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-violet focus-visible:outline-none data-[force=true]:left-[232px] md:flex',
          pinned ? 'left-[232px]' : 'left-16',
        )}
      >
        {pinned ? <PanelLeftClose className="size-5" aria-hidden /> : <PanelLeftOpen className="size-5" aria-hidden />}
      </button>
    </div>
  )
}
