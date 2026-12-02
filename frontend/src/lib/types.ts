export type Role = 'SUPER_ADMIN' | 'QA' | 'DEVELOPER'

export const ROLE_LABEL: Record<Role, string> = {
  SUPER_ADMIN: 'Super Admin',
  QA: 'QA Admin',
  DEVELOPER: 'Developer',
}

export interface User {
  id: number
  email: string
  full_name: string
  role: Role
  slack_name: string
  slack_mentions_enabled: boolean
}

/** A person as shown in pickers and lists. */
export interface UserBrief {
  id: number
  full_name: string
  email: string
  role: Role
}

/** What a super admin edits when managing the team. */
export interface ManagedUser extends User {
  is_active: boolean
  date_joined: string
}

export interface AuthResponse {
  access: string
  refresh: string
  user: User
}

/** QA admins and super admins are the tracking / approving side. */
export const isQaSide = (role: Role | undefined | null) => role === 'QA' || role === 'SUPER_ADMIN'

export interface ProjectBrief {
  id: number
  key: string
  name: string
  is_archived: boolean
}

export type SlackMode = '' | 'OFF' | 'WEBHOOK' | 'BOT'

export interface Project extends ProjectBrief {
  description: string
  slack_mode: SlackMode
  slack_channel_id: string
  slack_webhook_hint: string
  slack_bot_token_hint: string
  slack_connected: boolean
  created_at: string
  members: UserBrief[]
  open_ticket_count: number
  unassigned_ticket_count: number
}

export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
export type Severity = 'MINOR' | 'MAJOR' | 'BLOCKER'
export type Environment = '' | 'DEV' | 'STAGING' | 'PROD'
export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'READY_FOR_QA' | 'VERIFIED' | 'REOPENED' | 'NEEDS_INFO' | 'CLOSED' | 'WONT_FIX' | 'DUPLICATE'

export const PRIORITY_LABEL: Record<Priority, string> = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', CRITICAL: 'Critical' }
export const SEVERITY_LABEL: Record<Severity, string> = { MINOR: 'Minor', MAJOR: 'Major', BLOCKER: 'Blocker' }
export const ENVIRONMENT_LABEL: Record<Exclude<Environment, ''>, string> = { DEV: 'Development', STAGING: 'Staging', PROD: 'Production' }
export const STATUS_LABEL: Record<TicketStatus, string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In progress',
  READY_FOR_QA: 'Ready for QA',
  VERIFIED: 'Verified',
  REOPENED: 'Reopened',
  NEEDS_INFO: 'Needs info',
  CLOSED: 'Closed',
  WONT_FIX: "Won't fix",
  DUPLICATE: 'Duplicate',
}

export interface Assignee {
  user: UserBrief
  label: string
  assigned_at: string
  part_done_at: string | null
}

export type ApprovalKind = 'WONT_FIX' | 'DUPLICATE' | 'NEEDS_INFO'

export interface Approval {
  id: number
  kind: ApprovalKind
  kind_label: string
  state: 'PENDING' | 'APPROVED' | 'REJECTED'
  reason: string
  duplicate_of: number | null
  duplicate_of_key: string | null
  requested_by: UserBrief | null
  decided_by: UserBrief | null
  decision_note: string
  created_at: string
  decided_at: string | null
}

export interface Attachment {
  id: number
  original_name: string
  content_type: string
  size: number
  url: string
  uploaded_by: UserBrief | null
  created_at: string
  comment: number | null
}

export type TimelineItem =
  | { type: 'comment'; id: number; author: UserBrief | null; body: string; attachments: Attachment[]; created_at: string }
  | { type: 'activity'; id: number; kind: string; actor: UserBrief | null; data: Record<string, unknown>; created_at: string }

export interface Ticket {
  id: number
  key: string
  number: number
  project: ProjectBrief
  title: string
  description: string
  priority: Priority
  severity: Severity
  environment: Environment
  steps_to_reproduce: string
  expected_result: string
  actual_result: string
  build_version: string
  status: TicketStatus
  is_closed: boolean
  reporter: UserBrief
  assignees: Assignee[]
  allowed_moves: TicketStatus[]
  pending_approval: Approval | null
  attachment_count: number
  created_at: string
  updated_at: string
  first_assigned_at: string | null
  assigned_at: string | null
  first_started_at: string | null
  ready_for_qa_at: string | null
  verified_at: string | null
  closed_at: string | null
  reopen_count: number
}

export interface Page<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

/** Analytics */
export interface Metrics {
  reported: number
  assigned: number
  sent_to_qa: number
  closed: number
  wont_fix_or_duplicate: number
  open_now: number
  unassigned_now: number
  in_progress_now: number
  avg_pickup_hours: number | null
  avg_to_ready_hours: number | null
  avg_end_to_end_hours: number | null
  reopened: number
  reopen_rate: number | null
  on_time_rate: number | null
  late_count: number
  avg_delay_hours: number | null
  avg_ready_target_hours: number | null
  avg_pickup_target_hours: number | null
  overdue_now: number
}
export interface Breakdown {
  key: string
  label: string
  count: number
}
export interface TrendPoint {
  date: string
  reported: number
  closed: number
}
export interface WorkingHours {
  start: number
  end: number
  days: number[]
  timezone: string
}

export interface Overview {
  days: number
  working_hours: WorkingHours
  summary: Metrics
  previous: Metrics | null
  trend: TrendPoint[]
  by_priority: Breakdown[]
  by_severity: Breakdown[]
  by_status: Breakdown[]
  awaiting_qa: number
}
export interface DeveloperMetrics extends Metrics {
  developer: { id: number; full_name: string; email: string }
  overdue_items: OverdueItem[]
}
export interface ProjectMetrics extends Metrics {
  project: ProjectBrief
}
export interface MyAnalytics {
  days: number
  working_hours: WorkingHours
  targets: { pickup: Record<Priority, number>; ready: Record<Priority, number> }
  overdue_items: OverdueItem[]
  summary: Metrics
  previous: Metrics | null
  trend: TrendPoint[]
  by_status: Breakdown[]
  by_priority: Breakdown[]
  available_to_pick_up: number
}

export interface HandoffPoint {
  date: string
  picked_up: number
  handed_to_qa: number
}
export interface DevelopersReport {
  days: number
  working_hours: WorkingHours
  targets: { pickup: Record<Priority, number>; ready: Record<Priority, number> }
  developers: DeveloperMetrics[]
  summary: Metrics & { active_developers: number }
  previous: Metrics | null
  trend: HandoffPoint[]
}

export interface Preferences {
  pickup_targets: Record<Priority, number>
  ready_targets: Record<Priority, number>
  remind_overdue: boolean
  remind_unassigned: boolean
  unassigned_after_hours: number
  updated_at: string
  updated_by_name: string | null
  working_hours: WorkingHours
}

export interface OverdueItem {
  id: number
  key: string
  title: string
  priority: Priority
  status: TicketStatus
  project: string
  hours_open: number
  target_hours: number
  over_by_hours: number
}
