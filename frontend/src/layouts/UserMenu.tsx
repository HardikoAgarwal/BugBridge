import { ChevronsUpDown, LogOut, Moon, Sun, UserRound } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

import { useAuth } from '@/auth/AuthContext'
import { Avatar } from '@/components/ds/Avatar'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ROLE_LABEL } from '@/lib/types'
import { cn } from '@/lib/utils'
import { useTheme } from '@/theme/ThemeProvider'

/** Account menu: who you are, light/dark, profile, sign out. `dock` is the full-width button at the bottom of the sidebar. */
export function UserMenu({ variant = 'dock', className, labelClassName, trailingClassName }: { variant?: 'avatar' | 'dock'; className?: string; labelClassName?: string; trailingClassName?: string }) {
  const { user, logout } = useAuth()
  const { resolved, setChoice } = useTheme()
  const navigate = useNavigate()
  if (!user) return null
  const dark = resolved === 'dark'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {variant === 'dock' ? (
          <button type="button" aria-label={`Account menu, ${user.full_name}`} className={cn('flex w-full items-center gap-3 rounded-control p-2 text-left hover:bg-sunken', className)}>
            <Avatar name={user.full_name} size="md" className="size-9 rounded-[10px] text-[13px]" />
            <span className={cn('min-w-0 flex-1 leading-tight', labelClassName)}>
              <span className="block truncate text-sm font-semibold">{user.full_name}</span>
              <span className="block truncate text-xs font-normal text-ink-3">{ROLE_LABEL[user.role]}</span>
            </span>
            <ChevronsUpDown className={cn('size-4 shrink-0 text-ink-3', trailingClassName)} aria-hidden />
          </button>
        ) : (
          <button type="button" className="rounded-control" aria-label={`Account menu, ${user.full_name}`}>
            <Avatar name={user.full_name} size="md" />
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side={variant === 'dock' ? 'right' : 'bottom'} sideOffset={10} className="w-72 p-2">
        <div className="flex items-center gap-3 px-3 py-3">
          <Avatar name={user.full_name} size="lg" />
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-ink">{user.full_name}</p>
            <p className="truncate text-[13px] text-ink-2">{user.email}</p>
            <p className="mt-0.5 truncate text-xs text-ink-3">{ROLE_LABEL[user.role]}</p>
          </div>
        </div>
        <DropdownMenuSeparator className="my-1.5" />
        <DropdownMenuItem className="gap-3 px-3 py-2.5 text-sm" onClick={() => navigate('/profile')}>
          <UserRound className="size-[18px]" /> Profile
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-3 px-3 py-2.5 text-sm" onClick={() => setChoice(dark ? 'light' : 'dark')}>
          {dark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />} {dark ? 'Light mode' : 'Dark mode'}
        </DropdownMenuItem>
        <DropdownMenuSeparator className="my-1.5" />
        <DropdownMenuItem
          className="gap-3 px-3 py-2.5 text-sm"
          onClick={() => {
            logout()
            navigate('/login')
          }}
        >
          <LogOut className="size-[18px]" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
