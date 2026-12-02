import { BarChart3, Bug, LayoutDashboard, Settings2, Ticket, Users, type LucideIcon } from 'lucide-react'
import { Suspense } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'

import { useAuth } from '@/auth/AuthContext'
import { FullPageLoader } from '@/components/states'
import { ScrollToTop } from '@/components/ScrollToTop'
import { BRAND_NAME } from '@/features/auth/BrandMark'
import type { Role } from '@/lib/types'
import { cn } from '@/lib/utils'

import { Dock } from './Dock'
import { UserMenu } from './UserMenu'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  roles: Role[]
  end?: boolean
  /** Sub-pages, listed under the item when the sidebar is open (each is its own page). */
  children?: { to: string; label: string }[]
}

/** One shell for all three roles; each sees only the entries that make sense for them. Later phases add Tickets, Projects and Analytics here. */
const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, roles: ['SUPER_ADMIN', 'QA', 'DEVELOPER'], end: true },
  { to: '/tickets', label: 'Tickets', icon: Ticket, roles: ['SUPER_ADMIN', 'QA', 'DEVELOPER'] },
  { to: '/analytics', label: 'Analytics', icon: BarChart3, roles: ['SUPER_ADMIN', 'QA', 'DEVELOPER'] },
  { to: '/users', label: 'Team', icon: Users, roles: ['SUPER_ADMIN'] },
  {
    to: '/settings', label: 'Settings', icon: Settings2, roles: ['SUPER_ADMIN', 'QA'],
    children: [{ to: '/settings/targets', label: 'Targets & reminders' }, { to: '/settings/projects', label: 'Manage projects' }],
  },
]

export function AppLayout() {
  const { user } = useAuth()
  const items = NAV.filter((i) => user && i.roles.includes(user.role))
  const { pathname } = useLocation()
  return (
    <div className="flex min-h-dvh bg-canvas text-ink">
      <ScrollToTop />
      <Dock items={items} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-line bg-surface px-4 md:hidden">
          <span className="flex items-center gap-2 font-semibold">
            <Bug className="size-5" aria-hidden /> {BRAND_NAME}
          </span>
          <UserMenu variant="avatar" />
        </header>
        <main id="main" className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 md:px-8 md:py-8">
          <Suspense fallback={<FullPageLoader />}>
            <Outlet />
          </Suspense>
        </main>
        <nav aria-label="Primary" className="flex items-stretch justify-around border-t border-line bg-surface px-2 pb-[max(0.25rem,env(safe-area-inset-bottom))] md:hidden">
          {items.map((it) => {
            const group = !!it.children
            return (
              <NavLink
                key={it.to} to={it.children?.[0].to ?? it.to} end={it.end}
                className={({ isActive }) => cn('flex h-14 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium', (group ? pathname.startsWith(it.to) : isActive) ? 'text-ink' : 'text-ink-3')}
              >
                <it.icon className="size-[18px]" aria-hidden />
                {it.label}
              </NavLink>
            )
          })}
        </nav>
      </div>
    </div>
  )
}
