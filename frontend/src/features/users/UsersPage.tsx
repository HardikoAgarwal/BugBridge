import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2, UserCheck, UserX, Users } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { useAuth } from '@/auth/AuthContext'
import { Avatar } from '@/components/ds/Avatar'
import { Chip, DataTable, IconButton, EmptyState, ErrorState, SkeletonRows, TBODY, Td, Th } from '@/components/ds'
import { ConfirmDialog, type ConfirmOptions } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/api'
import { usersApi } from '@/lib/endpoints'
import { ROLE_LABEL, type ManagedUser, type Role } from '@/lib/types'

import { UserDialog } from './UserDialog'

const ROLE_TONE: Record<Role, 'violet' | 'blue' | 'slate'> = { SUPER_ADMIN: 'violet', QA: 'blue', DEVELOPER: 'slate' }

/** Super admin only: create people, set their role, deactivate or remove them. */
export function UsersPage() {
  const { user: me } = useAuth()
  const qc = useQueryClient()
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['users', 'manage'], queryFn: usersApi.manage.list })
  const [editing, setEditing] = useState<ManagedUser | null>(null)
  const [creating, setCreating] = useState(false)
  const [confirm, setConfirm] = useState<ConfirmOptions | null>(null)

  const toggleActive = useMutation({
    mutationFn: (u: ManagedUser) => usersApi.manage.update(u.id, { is_active: !u.is_active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }),
    onError: (e) => toast.error(errorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: (u: ManagedUser) => usersApi.manage.remove(u.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] })
      toast.success('User deleted')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Team</h1>
          <p className="mt-1 text-ink-2">Create accounts and choose who is QA, developer or super admin.</p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden /> Add member
        </Button>
      </div>

      {isLoading ? (
        <SkeletonRows rows={5} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : !data?.length ? (
        <EmptyState icon={Users} title="No team members yet" />
      ) : (
        <DataTable caption="Team members">
          <thead>
            <tr>
              <Th className="w-[34%]">Name</Th>
              <Th className="w-[16%]">Role</Th>
              <Th className="w-[16%]">Slack</Th>
              <Th className="w-[12%]">Status</Th>
              <Th className="w-[22%] text-right">Actions</Th>
            </tr>
          </thead>
          <tbody className={TBODY}>
            {data.map((u) => {
              const self = u.id === me?.id
              return (
                <tr key={u.id}>
                  <Td>
                    <div className="flex items-center gap-3">
                      <Avatar name={u.full_name} size="md" />
                      <div className="min-w-0">
                        <p className="truncate font-medium">{u.full_name}{self && <span className="ml-2 text-xs text-ink-3">(you)</span>}</p>
                        <p className="truncate text-[13px] text-ink-3">{u.email}</p>
                      </div>
                    </div>
                  </Td>
                  <Td>
                    <Chip tone={ROLE_TONE[u.role]}>{ROLE_LABEL[u.role]}</Chip>
                  </Td>
                  <Td className="text-sm text-ink-2">{u.slack_name ? `@${u.slack_name}` : '—'}</Td>
                  <Td>
                    <Chip tone={u.is_active ? 'green' : 'slate'}>{u.is_active ? 'Active' : 'Inactive'}</Chip>
                  </Td>
                  <Td className="text-right">
                    <div className="flex justify-end gap-1">
                      <IconButton label={`Edit ${u.full_name}`} icon={Pencil} onClick={() => setEditing(u)} />
                      <IconButton label={u.is_active ? `Deactivate ${u.full_name}` : `Activate ${u.full_name}`} icon={u.is_active ? UserX : UserCheck} disabled={self} onClick={() => toggleActive.mutate(u)} />
                      <IconButton
                        label={`Delete ${u.full_name}`}
                        icon={Trash2}
                        disabled={self}
                        onClick={() =>
                          setConfirm({
                            title: `Delete ${u.full_name}?`,
                            description: 'Their account is removed permanently. Deactivate instead if you only want to stop them signing in.',
                            confirmLabel: 'Delete user',
                            destructive: true,
                            onConfirm: () => remove.mutate(u),
                          })
                        }
                      />
                    </div>
                  </Td>
                </tr>
              )
            })}
          </tbody>
        </DataTable>
      )}

      <UserDialog open={creating || !!editing} user={editing} onClose={() => { setCreating(false); setEditing(null) }} />
      <ConfirmDialog options={confirm} onClose={() => setConfirm(null)} />
    </div>
  )
}
