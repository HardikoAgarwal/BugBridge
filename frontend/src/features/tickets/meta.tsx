import { SolidChip } from '@/components/ds'
import { PRIORITY_LABEL, SEVERITY_LABEL, STATUS_LABEL, type Priority, type Severity, type TicketStatus } from '@/lib/types'

import { PRIORITY_HUE, PRIORITY_ICON, SEVERITY_HUE, SEVERITY_ICON, STATUS_HUE, STATUS_ICON } from './ticket-ui'

export const PriorityChip = ({ priority, size = 'sm' }: { priority: Priority; size?: 'sm' | 'md' }) => (
  <SolidChip hue={PRIORITY_HUE[priority]} icon={PRIORITY_ICON[priority]} size={size}>{PRIORITY_LABEL[priority]}</SolidChip>
)
export const SeverityChip = ({ severity, size = 'sm' }: { severity: Severity; size?: 'sm' | 'md' }) => (
  <SolidChip hue={SEVERITY_HUE[severity]} icon={SEVERITY_ICON[severity]} size={size}>{SEVERITY_LABEL[severity]}</SolidChip>
)
export const StatusChip = ({ status, size = 'sm' }: { status: TicketStatus; size?: 'sm' | 'md' }) => (
  <SolidChip hue={STATUS_HUE[status]} icon={STATUS_ICON[status]} size={size}>{STATUS_LABEL[status]}</SolidChip>
)
