import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bug, Plus, Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

import { useAuth } from '@/auth/AuthContext'
import { EmptyState, ErrorState, SegmentedControl, Skeleton } from '@/components/ds'
import { Button } from '@/components/ui/button'
import { Dropdown } from '@/components/Dropdown'
import { Input } from '@/components/ui/input'
import { errorMessage } from '@/lib/api'
import { projectsApi, ticketsApi, type TicketFilters } from '@/lib/endpoints'
import { isQaSide, type Ticket } from '@/lib/types'

import { AssignDialog } from './assignees'
import { BugCard } from './BugCard'

type View = 'mine' | 'unassigned' | 'open' | 'closed'

const VIEW_FILTERS: Record<View, TicketFilters> = {
  mine: { assignee: 'me', open: true },
  unassigned: { assignee: 'unassigned', open: true },
  open: { open: true },
  closed: { open: false },
}

/** The search text, delayed a little so a request isn't sent for every keystroke. */
function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

export function TicketsPage() {
  const { user } = useAuth()
  const qc = useQueryClient()
  const qa = isQaSide(user?.role)
  const [view, setView] = useState<View>(qa ? 'open' : 'mine')
  const [projectId, setProjectId] = useState<number | ''>('')
  const [searchText, setSearchText] = useState('')
  const search = useDebounced(searchText.trim())
  const [page, setPage] = useState(1)
  const [assigning, setAssigning] = useState<Ticket | null>(null)

  const filters: TicketFilters = { ...VIEW_FILTERS[view], ...(projectId ? { project: projectId } : {}), ...(search ? { search } : {}), page }
  const narrowed = !!(search || projectId)
  const clearFilters = () => { setSearchText(''); setProjectId(''); setPage(1) }
  const tickets = useQuery({ queryKey: ['tickets', filters], queryFn: () => ticketsApi.list(filters), placeholderData: (prev) => prev })
  const projects = useQuery({ queryKey: ['projects', 'all'], queryFn: () => projectsApi.list() })

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['tickets'] })
    qc.invalidateQueries({ queryKey: ['projects'] })
  }
  const pickUp = useMutation({ mutationFn: (t: Ticket) => ticketsApi.pickUp(t.id), onSuccess: (t) => { refresh(); toast.success(`You picked up ${t.key}`) }, onError: (e) => { toast.error(errorMessage(e)); refresh() } })

  const views: { value: View; label: string }[] = qa
    ? [{ value: 'open', label: 'Open' }, { value: 'unassigned', label: 'Unassigned' }, { value: 'mine', label: 'Assigned to me' }, { value: 'closed', label: 'Closed' }].filter((v) => v.value !== 'mine') as { value: View; label: string }[]
    : [{ value: 'mine', label: 'Mine' }, { value: 'unassigned', label: 'Unassigned' }, { value: 'open', label: 'All open' }, { value: 'closed', label: 'Closed' }]

  const rows = tickets.data?.results ?? []
  const pages = Math.max(1, Math.ceil((tickets.data?.count ?? 0) / 25))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tickets</h1>
          <p className="mt-1 text-ink-2">{qa ? 'Every bug across your projects.' : 'Bugs in the projects you work on. Pick up anything unassigned.'}</p>
        </div>
        {qa && (
          <Button asChild>
            <Link to={projectId ? `/tickets/new?project=${projectId}` : '/tickets/new'}><Plus aria-hidden /> Report bug</Link>
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl ariaLabel="Ticket view" value={view} onChange={(v) => { setView(v); setPage(1) }} options={views} />
        <div role="search" aria-label="Filter bugs" className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
            <Input
              type="search" aria-label="Search bugs" placeholder="Search title or key (WEB-12)" value={searchText} className="h-9 pl-9"
              onChange={(e) => { setSearchText(e.target.value); setPage(1) }}
            />
          </div>
          <Dropdown
            ariaLabel="Filter by project" size="sm" className="w-48" value={projectId === '' ? null : projectId} anyLabel="All projects"
            onChange={(v) => { setProjectId(v ?? ''); setPage(1) }}
            options={(projects.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.key }))}
          />
          {narrowed && <Button type="button" variant="ghost" size="sm" onClick={clearFilters}><X aria-hidden /> Clear</Button>}
        </div>
      </div>

      {tickets.isLoading ? (
        <div className="space-y-6" aria-busy="true" aria-label="Loading bugs">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-52 rounded-panel" />)}</div>
      ) : tickets.error ? (
        <ErrorState error={tickets.error} onRetry={() => tickets.refetch()} />
      ) : !rows.length ? (
        <EmptyState
          icon={Bug}
          title={narrowed ? 'No bugs match these filters' : view === 'mine' ? 'Nothing assigned to you' : view === 'closed' ? 'No closed tickets yet' : 'No tickets here'}
          description={narrowed ? 'Try a different search or project, or clear the filters.' : view === 'mine' ? 'Check the Unassigned tab for bugs you can pick up.' : qa ? 'Report a bug to get started.' : undefined}
          action={narrowed ? <Button variant="outline" onClick={clearFilters}>Clear filters</Button> : undefined}
        />
      ) : (
        <>
          <ul className="flex flex-col gap-6" aria-label="Bugs">
            {rows.map((t) => (
              <BugCard
                key={t.id} ticket={t} qa={qa} meId={user?.id} busy={pickUp.isPending}
                onPickUp={() => pickUp.mutate(t)} onAssign={() => setAssigning(t)}
              />
            ))}
          </ul>
          {pages > 1 && (
            <div className="flex items-center justify-end gap-2 text-sm text-ink-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <span>Page {page} of {pages}</span>
              <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          )}
        </>
      )}

      <AssignDialog ticket={assigning} members={projects.data?.find((p) => p.id === assigning?.project.id)?.members ?? []} onClose={() => setAssigning(null)} />
    </div>
  )
}
