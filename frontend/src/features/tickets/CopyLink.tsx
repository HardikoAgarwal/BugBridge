import { Check, Link2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { IconButton } from '@/components/ds'
import { cn } from '@/lib/utils'

/** Copies the full link to a bug (`https://host/tickets/12`) so it can be pasted into chat or a commit. */
export function CopyLinkButton({ ticketId, ticketKey, className }: { ticketId: number; ticketKey: string; className?: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/tickets/${ticketId}`)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error('Could not copy the link.')
    }
  }
  return <IconButton label={copied ? 'Link copied' : `Copy link to ${ticketKey}`} icon={copied ? Check : Link2} onClick={copy} className={cn('relative z-10 hover:bg-surface/70', className)} />
}
