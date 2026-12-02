import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, ArchiveRestore, FolderKanban, Pencil, Plus, Send, Users } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Chip, DataTable, IconButton, EmptyState, ErrorState, SkeletonRows, TBODY, Td, Th } from '@/components/ds'
import { ConfirmDialog, type ConfirmOptions } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/api'
import { projectsApi } from '@/lib/endpoints'
import type { Project } from '@/lib/types'

import { MembersDialog } from './MembersDialog'
import { ProjectDialog } from './ProjectDialog'

/** QA side: create projects, choose who works on them, point them at a Slack channel, archive when done. */
export function ProjectsPage() {
  const qc = useQueryClient()
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['projects', 'all'], queryFn: () => projectsApi.list() })
  const [editing, setEditing] = useState<Project | null>(null)
  const [creating, setCreating] = useState(false)
  const [membersOf, setMembersOf] = useState<Project | null>(null)
  const [confirm, setConfirm] = useState<ConfirmOptions | null>(null)

  const archive = useMutation({
    mutationFn: (p: Project) => projectsApi.archive(p.id, !p.is_archived),
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ['projects'] })
      toast.success(p.is_archived ? 'Project archived' : 'Project restored')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const slackTest = useMutation({
    mutationFn: (p: Project) => projectsApi.slackTest(p.id),
    onSuccess: (r, p) => {
      if (r.ok) toast.success(r.live ? `Test message sent to ${p.name}'s Slack channel` : 'Slack isn’t connected on the server, so the message was only logged (set SLACK_BOT_TOKEN).')
      else toast.error(r.error)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden /> New project
        </Button>
      </div>

      {isLoading ? (
        <SkeletonRows rows={4} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : !data?.length ? (
        <EmptyState icon={FolderKanban} title="No projects yet" description="Create one, add its developers, then start reporting bugs." />
      ) : (
        <DataTable caption="Projects">
          <thead>
            <tr>
              <Th className="w-[30%]">Project</Th>
              <Th className="w-[20%]">Developers</Th>
              <Th className="w-[14%]">Open</Th>
              <Th className="w-[14%]">Unassigned</Th>
              <Th className="w-[22%] text-right">Actions</Th>
            </tr>
          </thead>
          <tbody className={TBODY}>
            {data.map((p) => (
              <tr key={p.id}>
                <Td>
                  <div className="flex items-center gap-2">
                    <span className="rounded-control bg-sunken px-1.5 py-0.5 font-mono text-xs font-semibold text-ink-2">{p.key}</span>
                    <span className="truncate font-medium">{p.name}</span>
                    {p.is_archived && <Chip size="sm">Archived</Chip>}
                  </div>
                  {p.slack_connected && <p className="mt-0.5 text-[13px] text-ink-3">Slack: {p.slack_mode === 'WEBHOOK' ? 'webhook' : `channel ${p.slack_channel_id}`}</p>}
                </Td>
                <Td className="text-sm text-ink-2">{p.members.length ? `${p.members.length} member${p.members.length > 1 ? 's' : ''}` : '—'}</Td>
                <Td>{p.open_ticket_count}</Td>
                <Td>{p.unassigned_ticket_count ? <Chip tone="amber" size="sm">{p.unassigned_ticket_count}</Chip> : 0}</Td>
                <Td className="text-right">
                  <div className="flex justify-end gap-1">
                    {p.slack_connected && <IconButton label={`Send a test Slack message for ${p.name}`} icon={Send} disabled={slackTest.isPending} onClick={() => slackTest.mutate(p)} />}
                    <IconButton label={`Members of ${p.name}`} icon={Users} onClick={() => setMembersOf(p)} />
                    <IconButton label={`Edit ${p.name}`} icon={Pencil} onClick={() => setEditing(p)} />
                    <IconButton
                      label={p.is_archived ? `Restore ${p.name}` : `Archive ${p.name}`}
                      icon={p.is_archived ? ArchiveRestore : Archive}
                      onClick={() =>
                        p.is_archived
                          ? archive.mutate(p)
                          : setConfirm({
                              title: `Archive ${p.name}?`,
                              description: 'No new tickets can be added and tickets are frozen. History and analytics are kept, and you can restore it any time.',
                              confirmLabel: 'Archive project',
                              destructive: true,
                              onConfirm: () => archive.mutate(p),
                            })
                      }
                    />
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}

      <ProjectDialog open={creating || !!editing} project={editing} onClose={() => { setCreating(false); setEditing(null) }} />
      <MembersDialog project={membersOf} onClose={() => setMembersOf(null)} />
      <ConfirmDialog options={confirm} onClose={() => setConfirm(null)} />
    </div>
  )
}
