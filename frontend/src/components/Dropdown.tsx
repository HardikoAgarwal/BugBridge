import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { fill, type Hue } from '@/components/ds/viz'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

export interface DropdownOption<T extends string | number> {
  value: T
  label: string
  /** Small grey text after the label. */
  hint?: string
  icon?: LucideIcon
  /** Tailwind classes for the icon, e.g. a tone colour. */
  iconClass?: string
  /** Colour of this value: tints the trigger while selected and colours the icon. */
  hue?: Hue
}

const ANY = '__any__'

/**
 * The app's one select: a themed trigger with a popover list, never the browser's native control.
 * `anyLabel` adds a "no selection" row (emits null); values may be strings or numbers.
 * Pass `id` / aria props straight from <Field> so its label points at the trigger.
 */
export function Dropdown<T extends string | number>({ value, onChange, options, placeholder, anyLabel, disabled, size = 'default', className, prefix, ariaLabel, id, ...aria }: {
  value: T | null
  onChange: (value: T | null) => void
  options: DropdownOption<T>[]
  placeholder?: string
  /** Adds a first row with this label that clears the selection. */
  anyLabel?: string
  disabled?: boolean
  size?: 'sm' | 'default'
  className?: string
  /** Text shown before the value on the trigger, e.g. "Project". */
  prefix?: ReactNode
  ariaLabel?: string
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}) {
  const selected = options.find((o) => value !== null && String(o.value) === String(value))
  const tint = selected?.hue ? { background: `color-mix(in srgb, ${fill(selected.hue)} 16%, var(--surface))`, borderColor: `color-mix(in srgb, ${fill(selected.hue)} 55%, transparent)` } : undefined
  const current = value === null ? (anyLabel ? ANY : undefined) : String(value)
  return (
    <Select
      value={current}
      disabled={disabled}
      onValueChange={(v) => onChange(v === ANY ? null : (options.find((o) => String(o.value) === v)?.value ?? null))}
    >
      <SelectTrigger id={id} size={size} aria-label={ariaLabel} {...aria} style={tint} className={cn('w-full min-w-36 font-medium text-ink', className)}>
        {prefix && <span className="font-normal text-ink-3">{prefix}</span>}
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {anyLabel && <SelectItem value={ANY} className="text-ink-3">{anyLabel}</SelectItem>}
        {options.map((o) => (
          <SelectItem key={String(o.value)} value={String(o.value)}>
            {o.icon && <o.icon className={cn('size-4', !o.hue && (o.iconClass ?? 'text-ink-3'))} style={o.hue ? { color: fill(o.hue) } : undefined} aria-hidden />}
            {!o.icon && o.hue && <span className="size-2.5 rounded-full" style={{ background: fill(o.hue) }} aria-hidden />}
            <span className="font-medium">{o.label}</span>
            {o.hint && <span className="ml-1 text-xs font-normal text-ink-3 in-data-[slot=select-value]:hidden">{o.hint}</span>}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
