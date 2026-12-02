import { Outlet, useLocation } from 'react-router-dom'

const TITLES = {
  targets: { title: 'Targets & reminders', description: 'How fast bugs should move, and when Slack should nudge people. Applies to the whole team.' },
  projects: { title: 'Manage projects', description: 'Each project has its own developers, ticket IDs and Slack channel.' },
}

/** A Settings tab is its own page (the tabs are listed under Settings in the sidebar): a title, then the page. */
export function SettingsLayout() {
  const { pathname } = useLocation()
  const page = pathname.startsWith('/settings/projects') ? TITLES.projects : TITLES.targets
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 pb-8">
      <div>
        <p className="text-[13px] font-semibold tracking-wide text-ink-3">Settings</p>
        <h1 className="text-[26px] leading-8 font-semibold tracking-tight">{page.title}</h1>
        <p className="mt-1 text-ink-2">{page.description}</p>
      </div>
      <Outlet />
    </div>
  )
}
