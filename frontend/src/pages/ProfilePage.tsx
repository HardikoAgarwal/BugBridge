import { useMutation } from '@tanstack/react-query'
import { KeyRound } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { useAuth } from '@/auth/AuthContext'
import { Avatar, Chip, Panel } from '@/components/ds'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Field, PasswordField } from '@/features/auth/fields'
import { ApiError, errorMessage } from '@/lib/api'
import { authApi } from '@/lib/endpoints'
import { ROLE_LABEL } from '@/lib/types'

/** One centred card: who you are at the top with a Change password button (it opens a dialog), then your details. */
export function ProfilePage() {
  const { user, setUser } = useAuth()
  const [name, setName] = useState(user?.full_name ?? '')
  const [slackName, setSlackName] = useState(user?.slack_name ?? '')
  const [passwordOpen, setPasswordOpen] = useState(false)

  const save = useMutation({
    mutationFn: () => authApi.updateMe({ full_name: name.trim(), slack_name: slackName.trim().replace(/^@/, '') }),
    onSuccess: (u) => {
      setUser(u)
      setSlackName(u.slack_name)
      toast.success('Profile saved')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  if (!user) return null

  const submitProfile = (e: FormEvent) => { e.preventDefault(); save.mutate() }

  return (
    <div className="mx-auto w-full max-w-xl py-2 sm:py-6">
      <Panel className="overflow-hidden">
        <header className="flex flex-col items-center bg-sunken px-6 pt-10 pb-8 text-center">
          <Avatar name={user.full_name} size="xl" />
          <h1 className="mt-4 text-2xl leading-8 font-semibold tracking-tight">{user.full_name}</h1>
          <p className="mt-0.5 text-[15px] text-ink-2">{user.email}</p>
          <Chip tone="blue" className="mt-3">{ROLE_LABEL[user.role]}</Chip>
          <Button type="button" variant="outline" size="sm" className="mt-5" onClick={() => setPasswordOpen(true)}><KeyRound aria-hidden /> Change password</Button>
        </header>

        <div className="p-6 sm:p-8">
          <form onSubmit={submitProfile} className="space-y-5" aria-labelledby="details-h">
            <h2 id="details-h" className="text-lg font-semibold tracking-tight">Your details</h2>
            <Field label="Full name">{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} className="h-11" />}</Field>
            <Field label="Slack profile name" optional hint="Your name in Slack, so channels can @-tag you when a bug is assigned to you.">
              {(p) => (
                <div className="relative">
                  <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-ink-3" aria-hidden>@</span>
                  <Input {...p} value={slackName} onChange={(e) => setSlackName(e.target.value.replace(/^@/, ''))} placeholder="dana.dev" autoCapitalize="none" className="h-11 pl-8" />
                </div>
              )}
            </Field>
            <Button type="submit" className="w-full" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save profile'}</Button>
          </form>

        </div>
      </Panel>
      <PasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </div>
  )
}

/** Change the password in a dialog, so it is one click from the top of the profile. */
function PasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">{open && <PasswordForm onClose={onClose} />}</DialogContent>
    </Dialog>
  )
}

function PasswordForm({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const pw = useMutation({
    mutationFn: () => authApi.changePassword(current, next),
    onSuccess: () => {
      toast.success('Password changed')
      onClose()
    },
    onError: (e) => toast.error(e instanceof ApiError ? (e.fieldErrors.new_password ?? e.fieldErrors.current_password ?? e.message) : errorMessage(e)),
  })
  const submit = (e: FormEvent) => { e.preventDefault(); pw.mutate() }
  return (
    <form onSubmit={submit} className="space-y-5">
      <DialogHeader>
        <DialogTitle>Change password</DialogTitle>
        <DialogDescription>Enter your current password, then choose a new one.</DialogDescription>
      </DialogHeader>
      <PasswordField label="Current password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus />
      <PasswordField label="New password" hint="At least 8 characters." autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={pw.isPending || !current || next.length < 8}>{pw.isPending ? 'Updating…' : 'Update password'}</Button>
      </DialogFooter>
    </form>
  )
}

