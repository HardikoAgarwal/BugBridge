import {
  AlertOctagon, ArrowDown, ArrowUp, Ban, CheckCheck, ChevronsUp, CircleDot, Copy, FilePenLine, HelpCircle, MessageSquareReply, Minus, Paperclip, PlusCircle,
  RotateCcw, ShieldCheck, ThumbsDown, Trash2, ThumbsUp, Timer, UserMinus, UserPlus, Undo2, HandHelping, Send, type LucideIcon,
} from 'lucide-react'

import type { Hue } from '@/components/ds/viz'
import type { Priority, Severity, TicketStatus } from '@/lib/types'

/** Colours and icons for every status, priority and severity, so a value looks the same everywhere. */
export const STATUS_HUE: Record<TicketStatus, Hue> = {
  OPEN: 'sky', IN_PROGRESS: 'lav', READY_FOR_QA: 'butter', VERIFIED: 'mint', REOPENED: 'rose', NEEDS_INFO: 'peach', CLOSED: 'slate', WONT_FIX: 'slate', DUPLICATE: 'slate',
}
export const STATUS_ICON: Record<TicketStatus, LucideIcon> = {
  OPEN: CircleDot, IN_PROGRESS: Timer, READY_FOR_QA: Send, VERIFIED: ShieldCheck, REOPENED: RotateCcw, NEEDS_INFO: HelpCircle, CLOSED: CheckCheck, WONT_FIX: Ban, DUPLICATE: Copy,
}
export const PRIORITY_HUE: Record<Priority, Hue> = { CRITICAL: 'rose', HIGH: 'peach', MEDIUM: 'butter', LOW: 'slate' }
export const PRIORITY_ICON: Record<Priority, LucideIcon> = { CRITICAL: ChevronsUp, HIGH: ArrowUp, MEDIUM: Minus, LOW: ArrowDown }
export const SEVERITY_HUE: Record<Severity, Hue> = { BLOCKER: 'rose', MAJOR: 'peach', MINOR: 'slate' }
export const SEVERITY_ICON: Record<Severity, LucideIcon> = { BLOCKER: AlertOctagon, MAJOR: AlertOctagon, MINOR: Minus }

export const isOpenStatus = (s: TicketStatus) => !['CLOSED', 'WONT_FIX', 'DUPLICATE'].includes(s)

/** Icon and colour for a history entry, used by the conversation's event rows and the timeline. */
export function activityLook(kind: string): { icon: LucideIcon; hue: Hue } {
  switch (kind) {
    case 'CREATED': return { icon: PlusCircle, hue: 'sky' }
    case 'ASSIGNED': return { icon: UserPlus, hue: 'lav' }
    case 'UNASSIGNED': return { icon: UserMinus, hue: 'slate' }
    case 'PICKED_UP': return { icon: HandHelping, hue: 'lav' }
    case 'RELEASED': return { icon: Undo2, hue: 'peach' }
    case 'EDITED': return { icon: FilePenLine, hue: 'slate' }
    case 'STATUS_CHANGED': return { icon: CircleDot, hue: 'sky' }
    case 'PART_READY': return { icon: Send, hue: 'butter' }
    case 'APPROVAL_REQUESTED': return { icon: MessageSquareReply, hue: 'butter' }
    case 'APPROVAL_DECIDED': return { icon: ThumbsUp, hue: 'mint' }
    case 'ATTACHED': return { icon: Paperclip, hue: 'slate' }
    case 'DETACHED': return { icon: Trash2, hue: 'rose' }
    default: return { icon: ThumbsDown, hue: 'slate' }
  }
}
