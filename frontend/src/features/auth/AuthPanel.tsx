import { GitPullRequestArrow, MessageSquareText, Radar, type LucideIcon } from 'lucide-react'

const POINTS: { icon: LucideIcon; label: string }[] = [
  { icon: Radar, label: 'Every bug tracked end to end' },
  { icon: GitPullRequestArrow, label: 'Developers pick up and ship fixes' },
  { icon: MessageSquareText, label: 'Slack alerts per project' },
]

/** The right half of the sign-in screen: a solid block of the brand colour with the product promise. */
export function AuthPanel() {
  return (
    <aside aria-label="About BugBridge" className="hidden min-h-0 flex-col justify-between overflow-hidden rounded-l-[2rem] bg-brand px-10 py-10 text-on-brand lg:flex xl:px-14 xl:py-12">
      <div className="max-w-[31rem]">
        <h2 className="text-[clamp(1.75rem,2.5vw,2.25rem)] leading-[1.12] font-semibold tracking-[-0.035em]">The bridge between QA and the people who fix it.</h2>
        <p className="mt-3 text-[15px] leading-relaxed text-on-brand-2">Report a bug, hand it to the right developer, and watch it move from open to verified.</p>
      </div>
      <ul className="flex flex-wrap gap-x-6 gap-y-2 border-t border-brand-line pt-5 text-[13px] font-medium">
        {POINTS.map(({ icon: Icon, label }) => (
          <li key={label} className="flex items-center gap-2">
            <Icon className="size-4 shrink-0" aria-hidden />
            {label}
          </li>
        ))}
      </ul>
    </aside>
  )
}
