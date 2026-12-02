import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, CheckCheck, ChevronRight, HandHelping, HelpCircle, Info, MessagesSquare, Pencil, Play, RotateCcw, Send, ShieldAlert, ShieldCheck, ThumbsDown, ThumbsUp, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'

import { useAuth } from '@/auth/AuthContext'
import { EmptyState, ErrorState, SegmentedControl, Skeleton, SkeletonRows } from '@/components/ds'
import { ConfirmDialog, type ConfirmOptions } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { ApiError, errorMessage } from '@/lib/api'
import { projectsApi, ticketsApi } from '@/lib/endpoints'
import { isQaSide, STATUS_LABEL, type TicketStatus } from '@/lib/types'
import { cn } from '@/lib/utils'

import { AssignDialog } from './assignees'
import { ApprovalRequestDialog, ReasonDialog } from './dialogs'
import { DetailsTab } from './DetailsTab'
import { Composer, Thread } from './Thread'
import { TicketHeader } from './TicketHeader'
import { TimelinePanel } from './TimelinePanel'

const PAGE = 'mx-auto w-full max-w-none'

type LeftTab = 'details' | 'discussion'
type Reasoned = { status: TicketStatus; title: string; label: string; confirm: string; description?: string; optional?: boolean }

/** Which status moves need a written reason, and how to ask for it. */
const REASONS: Partial<Record<TicketStatus, Omit<Reasoned, 'status'>>> = {
  REOPENED: { title: 'Reopen this bug', label: 'What still doesn’t work?', confirm: 'Reopen', description: 'Everyone on it is told and has another round to do.' },
  NEEDS_INFO: { title: 'Needs more info', label: 'What is missing?', confirm: 'Mark needs info', optional: true },
  WONT_FIX: { title: 'Mark as won’t fix', label: 'Reason', confirm: 'Won’t fix', optional: true },
  DUPLICATE: { title: 'Mark as duplicate', label: 'Which bug does this duplicate?', confirm: 'Mark duplicate', optional: true },
}

function Banner({ tone, icon: Icon, children, action }: { tone: 'amber' | 'sky' | 'rose'; icon: LucideIcon; children: React.ReactNode; action?: React.ReactNode }) {
  const cls = { amber: 'border-butter-line bg-butter text-butter-ink', sky: 'border-sky-line bg-sky text-sky-ink', rose: 'border-rose-line bg-rose text-rose-ink' }[tone]
  return (
    <div role="status" className={cn('flex flex-wrap items-center gap-2 rounded-control border px-3.5 py-2.5 text-[13px]', cls)}>
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{children}</span>
      {action}
    </div>
  )
}

/**
 * The bug page. A slim bar with the breadcrumb sits above everything; then the header (the bug's card, opened up: state tab, title, what's wrong,
 * the fields you can change, and the stub with reference, project and reporter); then the conversation with its composer next to a panel with the
 * details and timeline. Under ~1180px the panel drops below the conversation.
 */
export function TicketDetailPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const { user } = useAuth()
  const qc = useQueryClient()
  const qa = isQaSide(user?.role)
  const ticket = useQuery({ queryKey: ['tickets', 'detail', id], queryFn: () => ticketsApi.get(id), retry: false })
  const timeline = useQuery({ queryKey: ['tickets', 'timeline', id], queryFn: () => ticketsApi.timeline(id), enabled: ticket.isSuccess })
  const files = useQuery({ queryKey: ['tickets', 'files', id], queryFn: () => ticketsApi.attachments(id), enabled: ticket.isSuccess })
  const projects = useQuery({ queryKey: ['projects', 'all'], queryFn: () => projectsApi.list(), enabled: qa })

  const [tab, setTab] = useState<LeftTab>('details')
  const [assigning, setAssigning] = useState(false)
  const [asking, setAsking] = useState(false)
  const [reasoned, setReasoned] = useState<Reasoned | null>(null)
  const [declining, setDeclining] = useState(false)
  const [confirm, setConfirm] = useState<ConfirmOptions | null>(null)

  const refresh = () => qc.invalidateQueries({ queryKey: ['tickets'] })
  const move = useMutation({
    mutationFn: ({ status, reason }: { status: TicketStatus; reason?: string }) => ticketsApi.setStatus(id, status, reason),
    onSuccess: (t, vars) => {
      refresh()
      // With several assignees, marking your own part ready doesn't move the ticket yet.
      toast.success(vars.status === 'READY_FOR_QA' && t.status !== 'READY_FOR_QA' ? 'Your part is marked ready. QA is notified once everyone is done.' : t.status === 'CLOSED' && t.verified_at ? 'Fix verified and bug closed' : `Moved to ${STATUS_LABEL[t.status]}`)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const patch = useMutation({ mutationFn: (data: Parameters<typeof ticketsApi.update>[1]) => ticketsApi.update(id, data), onSuccess: refresh, onError: (e) => toast.error(errorMessage(e)) })
  const pickUp = useMutation({ mutationFn: () => ticketsApi.pickUp(id), onSuccess: () => { refresh(); toast.success('You picked this up') }, onError: (e) => toast.error(errorMessage(e)) })
  const decide = useMutation({
    mutationFn: ({ approval, approve }: { approval: number; approve: boolean }) => ticketsApi.decide(id, approval, approve),
    onSuccess: () => { refresh(); toast.success('Decision recorded') },
    onError: (e) => toast.error(errorMessage(e)),
  })

  if (ticket.isLoading) {
    return (
      <div className={cn(PAGE, 'space-y-4 pt-8')} aria-busy="true" aria-label="Loading bug">
        <Skeleton className="h-10 w-44" />
        <div className="space-y-4 rounded-panel border border-line bg-surface p-6 shadow-panel"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-16 w-full" /><Skeleton className="h-10 w-full" /></div>
        <div className="rounded-panel border border-line bg-surface p-5 shadow-panel"><SkeletonRows rows={3} /></div>
      </div>
    )
  }
  if (ticket.error) {
    const missing = ticket.error instanceof ApiError && ticket.error.status === 404
    return missing ? (
      <EmptyState icon={Ban} title="Bug not found" description="It may have been removed, or it belongs to a project you aren't on." action={<Button asChild variant="outline"><Link to="/tickets">Back to tickets</Link></Button>} />
    ) : (
      <ErrorState error={ticket.error} onRetry={() => ticket.refetch()} />
    )
  }
  const t = ticket.data!
  const mine = t.assignees.some((a) => a.user.id === user?.id)
  const members = projects.data?.find((p) => p.id === t.project.id)?.members ?? []
  const frozen = t.project.is_archived
  const can = (s: TicketStatus) => t.allowed_moves.includes(s)
  const pending = t.pending_approval
  const multi = t.assignees.length > 1

  /** Run a status move, asking for a reason first when that move needs one. */
  const go = (status: TicketStatus) => {
    const ask = qa ? REASONS[status] : undefined
    if (ask) return setReasoned({ status, ...ask })
    if (qa && status === 'CLOSED') {
      // Closing a fix that was waiting on QA is verifying it, so it is worded and confirmed as one step.
      const verifying = t.status === 'READY_FOR_QA'
      return setConfirm({
        title: verifying ? 'Verify and close this bug?' : 'Close this bug?',
        description: verifying
          ? <>You are confirming the fix works. <strong>{t.key}</strong> is closed and the developers are told. If it still fails later you can reopen it.</>
          : <><strong>{t.key}</strong> is closed. You can reopen it later if it comes back.</>,
        confirmLabel: verifying ? 'Verify & close' : 'Close bug',
        onConfirm: () => move.mutate({ status }),
      })
    }
    move.mutate({ status })
  }

  const primary: { key: string; label: string; icon: LucideIcon; run: () => void; outline?: boolean }[] = []
  if (!frozen) {
    if (!qa && !t.assignees.length && !t.is_closed) primary.push({ key: 'pick', label: 'Pick up', icon: HandHelping, run: () => setConfirm({
      title: 'Pick up this bug?',
      description: <>You become the owner of <strong>{t.key}</strong> and the other developers on the project will see it is taken. Only QA can release it afterwards.</>,
      confirmLabel: 'Pick up',
      onConfirm: () => pickUp.mutate(),
    }) })
    if (can('IN_PROGRESS')) primary.push({ key: 'start', label: t.status === 'IN_PROGRESS' ? 'Continue' : 'Start work', icon: Play, run: () => go('IN_PROGRESS') })
    if (!qa && can('READY_FOR_QA')) primary.push({ key: 'ready', label: multi ? 'My part is ready' : 'Ready for QA', icon: Send, run: () => go('READY_FOR_QA') })
    if (qa && t.status === 'READY_FOR_QA' && can('CLOSED')) primary.push({ key: 'verify', label: 'Verify & close', icon: ShieldCheck, run: () => go('CLOSED') })
    if (qa && t.status === 'VERIFIED' && can('CLOSED')) primary.push({ key: 'close', label: 'Close bug', icon: CheckCheck, run: () => go('CLOSED') })
    if (qa && t.status === 'READY_FOR_QA' && can('REOPENED')) primary.push({ key: 'reopen', label: 'Reopen', icon: RotateCcw, outline: true, run: () => go('REOPENED') })
  }

  // QA is looking at a fix: the only things to do are verify it or send it back.
  const reviewing = qa && t.status === 'READY_FOR_QA'
  const actions = (
    <>
      {primary.map((a) => {
        // A fix waiting for QA's verdict gets two clear choices: a green Verify & close, and a Reopen that warns in red.
        const verdict = reviewing && (a.key === 'verify' || a.key === 'reopen')
        return (
          <Button
            key={a.key} size={verdict ? 'default' : 'sm'} variant={a.outline ? 'outline' : 'default'} disabled={move.isPending || pickUp.isPending} onClick={a.run} data-primary-action={a.outline ? undefined : true}
            className={cn(verdict && a.key === 'verify' && 'bg-[var(--viz-mint)] text-[var(--on-mint)] hover:bg-[var(--viz-mint)] hover:brightness-95', verdict && a.key === 'reopen' && 'border-rose-line text-rose-ink hover:bg-rose')}
          >
            <a.icon aria-hidden /> {a.label}
          </Button>
        )
      })}
      {qa && !frozen && !reviewing && <Button size="sm" variant="outline" onClick={() => navigate(`/tickets/${id}/edit`)}><Pencil aria-hidden /> Edit details</Button>}
      {!qa && !frozen && mine && !t.is_closed && !pending && <Button size="sm" variant="outline" onClick={() => setAsking(true)}><HelpCircle aria-hidden /> Ask QA</Button>}
    </>
  )

  return (
    <div className={cn(PAGE, 'pb-10')}>
      <nav aria-label="Breadcrumb" className="flex h-9 items-center border-b border-line pb-3">
        <ol className="flex min-w-0 items-center gap-1.5 text-sm">
          <li><Link to="/tickets" className="rounded-sm font-medium whitespace-nowrap text-ink-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-violet focus-visible:outline-none">Tickets</Link></li>
          <li aria-hidden className="text-ink-3"><ChevronRight className="size-3.5" /></li>
          <li className="min-w-0 truncate font-mono font-semibold text-ink" aria-current="page">{t.key}</li>
        </ol>
      </nav>

      <div className="pt-4">
        <TicketHeader
          ticket={t} meId={user?.id} qa={qa} busy={move.isPending || patch.isPending} frozen={frozen} actions={actions}
          onMove={go} onPatch={(p) => patch.mutate(p)} onAssign={() => setAssigning(true)}
        />
        <div className="mt-3 space-y-2">
          {frozen && <Banner tone="amber" icon={ShieldAlert}>This project is archived, so the bug is frozen. Restore the project to change it.</Banner>}
          {pending && (
            <Banner
              tone="amber" icon={HelpCircle}
              action={qa && (
                <span className="flex gap-2">
                  <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ approval: pending.id, approve: true })}><ThumbsUp aria-hidden /> Approve</Button>
                  <Button size="sm" variant="outline" onClick={() => setDeclining(true)}><ThumbsDown aria-hidden /> Decline</Button>
                </span>
              )}
            >
              <strong>{pending.requested_by?.full_name}</strong> asks to mark this <strong>{pending.kind_label}{pending.duplicate_of_key ? ` of ${pending.duplicate_of_key}` : ''}</strong>: “{pending.reason}”
            </Banner>
          )}
        </div>
      </div>

      {/* On wide screens both columns share one fixed height and scroll inside, so the details and the timeline always line up. */}
      <div className="flex flex-col gap-6 pt-8 min-[1180px]:h-[max(34rem,calc(100svh-6rem))] min-[1180px]:flex-row md:pt-10">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <SegmentedControl<LeftTab>
            ariaLabel="Bug sections" value={tab} onChange={setTab} fullWidth className="mb-5 shrink-0 p-1.5 [&>button]:h-11 [&>button]:text-[15px]"
            options={[{ value: 'details', label: 'Details', icon: Info }, { value: 'discussion', label: 'Discussion', icon: MessagesSquare, count: (timeline.data ?? []).filter((i) => i.type === 'comment').length }]}
          />
          <div className="scroll-quiet min-h-0 flex-1 min-[1180px]:overflow-y-auto">
            {tab === 'details' && (
              <DetailsTab ticket={t} files={files.data ?? []} frozen={frozen} qa={qa} meId={user?.id} onFilesChanged={() => qc.invalidateQueries({ queryKey: ['tickets', 'files', id] })} />
            )}
            {tab === 'discussion' && (
              <section aria-label="Discussion" className="flex h-[max(32rem,70svh)] min-h-0 flex-col overflow-hidden rounded-panel border border-line bg-thread shadow-panel min-[1180px]:h-full">
                {timeline.isLoading ? <div className="p-6"><SkeletonRows rows={3} /></div> : timeline.error ? <div className="p-6"><ErrorState error={timeline.error} onRetry={() => timeline.refetch()} /></div> : (
                  <Thread ticket={t} items={timeline.data ?? []} meId={user?.id} />
                )}
                <Composer ticketId={id} onSent={() => { qc.invalidateQueries({ queryKey: ['tickets', 'timeline', id] }); qc.invalidateQueries({ queryKey: ['tickets', 'files', id] }) }} />
              </section>
            )}
          </div>
        </div>
        <TimelinePanel ticket={t} items={timeline.data ?? []} />
      </div>

      <ConfirmDialog options={confirm} onClose={() => setConfirm(null)} />
      <AssignDialog ticket={assigning ? t : null} members={members} onClose={() => setAssigning(false)} />
      <ApprovalRequestDialog ticket={t} open={asking} onClose={() => setAsking(false)} />
      <ReasonDialog
        open={!!reasoned} title={reasoned?.title ?? ''} description={reasoned?.description} label={reasoned?.label ?? ''} confirmLabel={reasoned?.confirm ?? ''} optional={reasoned?.optional}
        onSubmit={(reason) => ticketsApi.setStatus(id, reasoned!.status, reason).then(refresh)} onClose={() => setReasoned(null)}
      />
      <ReasonDialog
        open={declining} title="Decline this request" description="The developer sees your note." label="Why are you declining?" confirmLabel="Decline" destructive
        onSubmit={(note) => ticketsApi.decide(id, pending!.id, false, note).then(refresh)} onClose={() => setDeclining(false)}
      />
    </div>
  )
}
