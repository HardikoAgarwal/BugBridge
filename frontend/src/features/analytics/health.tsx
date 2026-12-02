import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { fill, on, type Hue } from './chart-kit'

/** Green = on target, amber = a little over, red = clearly late. `none` means there is nothing to judge yet. */
export type Health = 'good' | 'warn' | 'bad' | 'none'

export const HEALTH_HUE: Record<Health, Hue> = { good: 'mint', warn: 'butter', bad: 'rose', none: 'slate' }
/** Text colour for a figure on a normal surface. */
export const HEALTH_TEXT: Record<Health, string> = { good: 'text-[var(--viz-mint)]', warn: 'text-[var(--viz-butter)]', bad: 'text-[var(--viz-rose)]', none: 'text-ink' }

/** How far over its target a time is allowed to be before it turns from amber to red. */
export const GRACE = 1.25

/** A time against its target: at or under is green, up to 25% over is amber, beyond that red. */
export function vsTarget(value: number | null, target: number | null): Health {
  if (value === null || target === null || target <= 0) return 'none'
  return value <= target ? 'good' : value <= target * GRACE ? 'warn' : 'bad'
}

/** A "higher is better" rate (e.g. on-time): green from `good` up, amber from `warn` up, red below. */
export function highIsGood(rate: number | null, good = 0.85, warn = 0.65): Health {
  return rate === null ? 'none' : rate >= good ? 'good' : rate >= warn ? 'warn' : 'bad'
}

/** A "lower is better" rate (e.g. reopen rate). */
export function lowIsGood(rate: number | null, good = 0.1, warn = 0.25): Health {
  return rate === null ? 'none' : rate <= good ? 'good' : rate <= warn ? 'warn' : 'bad'
}

/** A solid chip in the health colour. Always carries words, so colour is never the only signal. */
export function HealthChip({ health, icon: Icon, children, className = '' }: { health: Health; icon?: LucideIcon; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex h-7 items-center gap-1 rounded-chip px-2.5 text-[13px] font-semibold whitespace-nowrap tabular-nums ${className}`} style={{ background: fill(HEALTH_HUE[health]), color: on(HEALTH_HUE[health]) }}>
      {Icon && <Icon className="size-3.5" aria-hidden />}
      {children}
    </span>
  )
}

export const HEALTH_WORD: Record<Health, string> = { good: 'On target', warn: 'Slightly over', bad: 'Over target', none: 'No data' }
