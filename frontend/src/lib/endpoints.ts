import { api } from './api'
import type {
  Approval, ApprovalKind, AuthResponse, Attachment, DevelopersReport, Preferences, Environment, ManagedUser, MyAnalytics, Overview, Page, Priority, Project,
  ProjectMetrics, Role, Severity, SlackMode, Ticket, TicketStatus, TimelineItem, User, UserBrief,
} from './types'

export const authApi = {
  login: (email: string, password: string) => api.post<AuthResponse>('/auth/login/', { email, password }).then((r) => r.data),
  me: () => api.get<User>('/auth/me/').then((r) => r.data),
  updateMe: (data: Partial<Pick<User, 'full_name' | 'slack_name' | 'slack_mentions_enabled'>>) =>
    api.patch<User>('/auth/me/', data).then((r) => r.data),
  changePassword: (current_password: string, new_password: string) =>
    api.post('/auth/change-password/', { current_password, new_password }).then(() => undefined),
}

export interface ManagedUserInput {
  email: string
  full_name: string
  role: Role
  password?: string
  slack_name?: string
  is_active?: boolean
}

export const usersApi = {
  /** Active team directory; any signed-in user. */
  directory: (role?: Role) => api.get<UserBrief[]>('/users/', { params: role ? { role } : undefined }).then((r) => r.data),
  /** Super admin only. */
  manage: {
    list: () => api.get<ManagedUser[]>('/users/manage/').then((r) => r.data),
    create: (data: ManagedUserInput) => api.post<ManagedUser>('/users/manage/', data).then((r) => r.data),
    update: (id: number, data: Partial<ManagedUserInput>) => api.patch<ManagedUser>(`/users/manage/${id}/`, data).then((r) => r.data),
    remove: (id: number) => api.delete(`/users/manage/${id}/`).then(() => undefined),
  },
}

export interface ProjectInput {
  name: string
  key: string
  description?: string
  slack_mode?: SlackMode
  slack_channel_id?: string
  /** Secrets are write-only: leave them out to keep what is saved. */
  slack_webhook_url?: string
  slack_bot_token?: string
}

export const projectsApi = {
  list: (params?: { is_archived?: boolean }) => api.get<Page<Project>>('/projects/', { params: { page_size: 100, ...params } }).then((r) => r.data.results),
  create: (data: ProjectInput) => api.post<Project>('/projects/', data).then((r) => r.data),
  update: (id: number, data: Partial<ProjectInput>) => api.patch<Project>(`/projects/${id}/`, data).then((r) => r.data),
  archive: (id: number, archived: boolean) => api.post<Project>(`/projects/${id}/${archived ? 'archive' : 'unarchive'}/`).then((r) => r.data),
  addMember: (id: number, userId: number) => api.post<Project>(`/projects/${id}/members/`, { user_id: userId }).then((r) => r.data),
  slackTest: (id: number) => api.post<{ ok: boolean; live?: boolean; mode?: string; error: string }>(`/projects/${id}/slack-test/`).then((r) => r.data),
  removeMember: (id: number, userId: number) => api.delete<Project>(`/projects/${id}/members/${userId}/`).then((r) => r.data),
}

export interface AssigneeInput {
  user: number
  label: string
}

export interface TicketInput {
  project?: number
  assignees?: AssigneeInput[]
  title: string
  description: string
  priority: Priority
  severity: Severity
  environment: Environment
  steps_to_reproduce: string
  expected_result: string
  actual_result: string
  build_version: string
}

export interface TicketFilters {
  project?: number
  status?: string
  assignee?: string
  priority?: string
  open?: boolean
  pending_approval?: boolean
  needs_attention?: boolean
  search?: string
  page?: number
  page_size?: number
}

export const ticketsApi = {
  list: (params: TicketFilters) => api.get<Page<Ticket>>('/tickets/', { params }).then((r) => r.data),
  create: (data: TicketInput) => api.post<Ticket>('/tickets/', data).then((r) => r.data),
  update: (id: number, data: Partial<TicketInput>) => api.patch<Ticket>(`/tickets/${id}/`, data).then((r) => r.data),
  assign: (id: number, assignees: AssigneeInput[]) => api.post<Ticket>(`/tickets/${id}/assign/`, { assignees }).then((r) => r.data),
  pickUp: (id: number) => api.post<Ticket>(`/tickets/${id}/pick-up/`).then((r) => r.data),
  release: (id: number, reason: string, user?: number) => api.post<Ticket>(`/tickets/${id}/release/`, { reason, user }).then((r) => r.data),
  get: (id: number) => api.get<Ticket>(`/tickets/${id}/`).then((r) => r.data),
  timeline: (id: number) => api.get<TimelineItem[]>(`/tickets/${id}/timeline/`).then((r) => r.data),
  setStatus: (id: number, status: TicketStatus, reason = '') => api.post<Ticket>(`/tickets/${id}/status/`, { status, reason }).then((r) => r.data),
  approvals: (id: number) => api.get<Approval[]>(`/tickets/${id}/approvals/`).then((r) => r.data),
  requestApproval: (id: number, data: { kind: ApprovalKind; reason: string; duplicate_of?: number | null }) =>
    api.post<Approval>(`/tickets/${id}/approvals/`, data).then((r) => r.data),
  decide: (id: number, approvalId: number, approve: boolean, note = '') =>
    api.post<Ticket>(`/tickets/${id}/approvals/${approvalId}/decide/`, { approve, note }).then((r) => r.data),
  comment: (id: number, body: string, files: File[] = []) => {
    const form = new FormData()
    form.append('body', body)
    files.forEach((f) => form.append('files', f))
    return api.post(`/tickets/${id}/comments/`, form).then((r) => r.data)
  },
  attachments: (id: number) => api.get<Attachment[]>(`/tickets/${id}/attachments/`).then((r) => r.data),
  deleteAttachment: (id: number, attachmentId: number) => api.delete(`/tickets/${id}/attachments/${attachmentId}/`).then(() => undefined),
  attach: (id: number, files: File[]) => {
    const form = new FormData()
    files.forEach((f) => form.append('files', f))
    return api.post<Attachment[]>(`/tickets/${id}/attachments/`, form).then((r) => r.data)
  },
}

export interface AnalyticsParams {
  days: number
  project?: number
}

export const analyticsApi = {
  overview: (p: AnalyticsParams) => api.get<Overview>('/analytics/overview/', { params: p }).then((r) => r.data),
  developers: (p: AnalyticsParams) => api.get<DevelopersReport>('/analytics/developers/', { params: p }).then((r) => r.data),
  projects: (p: AnalyticsParams) => api.get<{ days: number; projects: ProjectMetrics[] }>('/analytics/projects/', { params: p }).then((r) => r.data.projects),
  me: (p: AnalyticsParams) => api.get<MyAnalytics>('/analytics/me/', { params: p }).then((r) => r.data),
}

export type PreferencesInput = Partial<Pick<Preferences, 'pickup_targets' | 'ready_targets' | 'remind_overdue' | 'remind_unassigned' | 'unassigned_after_hours'>>

export const settingsApi = {
  get: () => api.get<Preferences>('/settings/').then((r) => r.data),
  update: (data: PreferencesInput) => api.patch<Preferences>('/settings/', data).then((r) => r.data),
}
