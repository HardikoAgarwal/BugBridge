import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Dropdown } from '@/components/Dropdown'
import { Field, FormAlert } from '@/features/auth/fields'
import { ApiError, errorMessage } from '@/lib/api'
import { usersApi, type ManagedUserInput } from '@/lib/endpoints'
import { ROLE_LABEL, type ManagedUser, type Role } from '@/lib/types'

const ROLES = Object.keys(ROLE_LABEL) as Role[]

/** Create (user = null) or edit one team member. The password is required when creating and optional when editing. */
export function UserDialog({ open, user, onClose }: { open: boolean; user: ManagedUser | null; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">{open && <UserForm key={user?.id ?? 'new'} user={user} onClose={onClose} />}</DialogContent>
    </Dialog>
  )
}

function UserForm({ user, onClose }: { user: ManagedUser | null; onClose: () => void }) {
  const qc = useQueryClient()
  const [email, setEmail] = useState(user?.email ?? '')
  const [name, setName] = useState(user?.full_name ?? '')
  const [role, setRole] = useState<Role>(user?.role ?? 'DEVELOPER')
  const [slackId, setSlackId] = useState(user?.slack_name ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const save = useMutation({
    mutationFn: () => {
      const data: ManagedUserInput = { email: email.trim(), full_name: name.trim(), role, slack_name: slackId.trim() }
      if (password) data.password = password
      return user ? usersApi.manage.update(user.id, data) : usersApi.manage.create(data)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] })
      toast.success(user ? 'User updated' : 'User created')
      onClose()
    },
    onError: (e) => {
      setFieldErrors(e instanceof ApiError ? e.fieldErrors : {})
      setError(errorMessage(e))
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setFieldErrors({})
    save.mutate()
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <DialogHeader>
        <DialogTitle>{user ? 'Edit team member' : 'Add team member'}</DialogTitle>
        <DialogDescription>{user ? 'Change their details or role. Leave the password blank to keep it.' : 'They can sign in right away with this email and password.'}</DialogDescription>
      </DialogHeader>
      <FormAlert message={error && Object.keys(fieldErrors).length === 0 ? error : null} />
      <Field label="Full name" error={fieldErrors.full_name}>{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} required />}</Field>
      <Field label="Email" error={fieldErrors.email}>{(p) => <Input {...p} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />}</Field>
      <Field label="Role">
        {(p) => <Dropdown {...p} value={role} onChange={(v) => v && setRole(v)} options={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} />}
      </Field>
      <Field label="Slack profile name" optional hint="Used to @-tag them in Slack, without the @." error={fieldErrors.slack_name}>{(p) => <Input {...p} value={slackId} onChange={(e) => setSlackId(e.target.value)} placeholder="dana.dev" />}</Field>
      <Field label={user ? 'New password' : 'Password'} optional={!!user} hint="At least 8 characters." error={fieldErrors.password}>
        {(p) => <Input {...p} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required={!user} minLength={8} />}
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : user ? 'Save changes' : 'Create user'}
        </Button>
      </DialogFooter>
    </form>
  )
}
