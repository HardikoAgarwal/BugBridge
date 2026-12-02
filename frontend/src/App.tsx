import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'

import { RequireRole } from '@/auth/RequireRole'
import { FullPageLoader } from '@/components/states'
import { LoginPage } from '@/features/auth/LoginPage'
import { AppLayout } from '@/layouts/AppLayout'
import { DashboardPage } from '@/pages/DashboardPage'
import { NotFoundPage } from '@/pages/NotFoundPage'

const ProfilePage = lazy(() => import('@/pages/ProfilePage').then((m) => ({ default: m.ProfilePage })))
const ProjectsPage = lazy(() => import('@/features/projects/ProjectsPage').then((m) => ({ default: m.ProjectsPage })))
const TicketsPage = lazy(() => import('@/features/tickets/TicketsPage').then((m) => ({ default: m.TicketsPage })))
const TicketDetailPage = lazy(() => import('@/features/tickets/TicketDetailPage').then((m) => ({ default: m.TicketDetailPage })))
const AnalyticsPage = lazy(() => import('@/features/analytics/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })))
const ReportBugPage = lazy(() => import('@/features/tickets/ReportBugPage').then((m) => ({ default: m.ReportBugPage })))
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const SettingsLayout = lazy(() => import('@/features/settings/SettingsLayout').then((m) => ({ default: m.SettingsLayout })))
const UsersPage = lazy(() => import('@/features/users/UsersPage').then((m) => ({ default: m.UsersPage })))

export default function App() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />

        <Route element={<RequireRole />}>
          <Route element={<AppLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="tickets" element={<TicketsPage />} />
            <Route element={<RequireRole roles={['SUPER_ADMIN', 'QA']} />}>
              <Route path="tickets/new" element={<ReportBugPage />} />
              <Route path="tickets/:id/edit" element={<ReportBugPage />} />
            </Route>
            <Route path="tickets/:id" element={<TicketDetailPage />} />
            <Route path="analytics" element={<AnalyticsPage />} />
            <Route element={<RequireRole roles={['SUPER_ADMIN', 'QA']} />}>
              <Route path="projects" element={<Navigate to="/settings/projects" replace />} />
              <Route path="settings" element={<SettingsLayout />}>
                <Route index element={<Navigate to="targets" replace />} />
                <Route path="targets" element={<SettingsPage />} />
                <Route path="projects" element={<ProjectsPage />} />
              </Route>
            </Route>
            <Route element={<RequireRole roles={['SUPER_ADMIN']} />}>
              <Route path="users" element={<UsersPage />} />
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  )
}
