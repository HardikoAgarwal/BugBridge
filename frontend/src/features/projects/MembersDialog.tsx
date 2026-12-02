import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { UserMinus, UserPlus } from 'lucide-react'
import { toast } from 'sonner'

import { Avatar } from '@/components/ds/Avatar'
import { IconButton } from '@/components/ds'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { errorMessage } from '@/lib/api'
import { projectsApi, usersApi } from '@/lib/endpoints'
import type { Project } from '@/lib/types'

/** Add or remove the developers who work on a project. Removing someone returns their unfinished tickets to the pool. */
export function MembersDialog({ project, onClose }: { project: Project | null; onClose: () => void }) {
  const qc = useQueryClient()
  const { data: developers } = useQuery({ queryKey: ['users', 'directory', 'DEVELOPER'], queryFn: () => usersApi.directory('DEVELOPER'), enabled: !!project })
  const refresh = () => qc.invalidateQueries({ queryKey: ['projects'] })
  const add = useMutation({ mutationFn: (userId: number) => projectsApi.addMember(project!.id, userId), onSuccess: refresh, onError: (e) => toast.error(errorMessage(e)) })
  const remove = useMutation({
    mutationFn: (userId: number) => projectsApi.removeMember(project!.id, userId),
    onSuccess: () => {
      refresh()
      qc.invalidateQueries({ queryKey: ['tickets'] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  // The dialog gets a snapshot; read the live copy so adds and removes show up immediately.
  const live = useQuery({ queryKey: ['projects', 'all'], queryFn: () => projectsApi.list(), enabled: !!project, select: (rows) => rows.find((p) => p.id === project?.id) ?? project })
  const current = live.data ?? project
  const memberIds = new Set(current?.members.map((m) => m.id))
  const candidates = (developers ?? []).filter((d) => !memberIds.has(d.id))

  return (
    <Dialog open={!!project} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{current?.name} members</DialogTitle>
          <DialogDescription>Members see every ticket in this project and can pick up unassigned ones.</DialogDescription>
        </DialogHeader>
        <section aria-label="Current members" className="space-y-2">
          {current?.members.length ? (
            current.members.map((m) => (
              <div key={m.id} className="flex items-center gap-3 rounded-control border border-line bg-surface p-2.5">
                <Avatar name={m.full_name} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{m.full_name}</p>
                  <p className="truncate text-[13px] text-ink-3">{m.email}</p>
                </div>
                <IconButton label={`Remove ${m.full_name} from the project`} icon={UserMinus} disabled={remove.isPending} onClick={() => remove.mutate(m.id)} />
              </div>
            ))
          ) : (
            <p className="text-sm text-ink-3">No developers yet. Add someone below.</p>
          )}
        </section>
        <section aria-label="Add a developer" className="space-y-2 border-t border-line pt-4">
          <h3 className="text-[13px] font-semibold">Add a developer</h3>
          {candidates.length ? (
            candidates.map((d) => (
              <div key={d.id} className="flex items-center gap-3">
                <Avatar name={d.full_name} size="sm" />
                <span className="min-w-0 flex-1 truncate text-sm">{d.full_name}</span>
                <Button variant="outline" size="sm" disabled={add.isPending} onClick={() => add.mutate(d.id)}>
                  <UserPlus aria-hidden /> Add
                </Button>
              </div>
            ))
          ) : (
            <p className="text-sm text-ink-3">Every developer is already on this project.</p>
          )}
        </section>
      </DialogContent>
    </Dialog>
  )
}
