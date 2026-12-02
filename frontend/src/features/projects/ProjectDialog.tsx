import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { SegmentedControl } from '@/components/ds'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Field, FormAlert } from '@/features/auth/fields'
import { ApiError, errorMessage } from '@/lib/api'
import { projectsApi } from '@/lib/endpoints'
import type { Project, SlackMode } from '@/lib/types'

export function ProjectDialog({ open, project, onClose }: { open: boolean; project: Project | null; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">{open && <ProjectForm key={project?.id ?? 'new'} project={project} onClose={onClose} />}</DialogContent>
    </Dialog>
  )
}

function ProjectForm({ project, onClose }: { project: Project | null; onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState(project?.name ?? '')
  const [key, setKey] = useState(project?.key ?? '')
  const [description, setDescription] = useState(project?.description ?? '')
  const [mode, setMode] = useState<SlackMode>(project?.slack_mode || (project?.slack_channel_id ? 'BOT' : 'OFF'))
  const [channel, setChannel] = useState(project?.slack_channel_id ?? '')
  const [webhook, setWebhook] = useState('')
  const [token, setToken] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const save = useMutation({
    mutationFn: () => {
      // Secrets are only sent when typed: leaving a box empty keeps what is saved.
      const data = {
        name: name.trim(), key: key.trim().toUpperCase(), description: description.trim(), slack_mode: mode, slack_channel_id: channel.trim(),
        ...(webhook.trim() ? { slack_webhook_url: webhook.trim() } : {}), ...(token.trim() ? { slack_bot_token: token.trim() } : {}),
      }
      return project ? projectsApi.update(project.id, data) : projectsApi.create(data)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['projects'] })
      toast.success(project ? 'Project updated' : 'Project created')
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
    <form onSubmit={submit} className="space-y-6">
      <DialogHeader>
        <DialogTitle>{project ? 'Edit project' : 'New project'}</DialogTitle>
        <DialogDescription>Developers only see the projects they are added to.</DialogDescription>
      </DialogHeader>
      <FormAlert message={error && Object.keys(fieldErrors).length === 0 ? error : null} />
      <div className="grid gap-5 sm:grid-cols-[1fr_12rem]">
      <Field label="Name" error={fieldErrors.name}>{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} required className="h-11" />}</Field>
      <Field label="Key" error={fieldErrors.key}>
        {(p) => <Input {...p} value={key} onChange={(e) => setKey(e.target.value.toUpperCase())} maxLength={6} required className="h-11 font-mono uppercase" />}
      </Field>
      </div>
      <Field label="Description" optional>{(p) => <Textarea {...p} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
      <fieldset className="space-y-5 rounded-panel bg-surface-2 p-5">
        <legend className="sr-only">Slack notifications</legend>
        <p className="text-[13px] font-semibold text-ink">Slack notifications</p>
        <SegmentedControl<SlackMode>
          ariaLabel="How to connect Slack" value={mode} onChange={setMode} fullWidth
          options={[{ value: 'OFF', label: 'Off' }, { value: 'WEBHOOK', label: 'Webhook' }, { value: 'BOT', label: 'Bot token' }]}
        />
        {mode === 'WEBHOOK' && (
          <Field label="Channel webhook URL" error={fieldErrors.slack_webhook_url}>
            {(p) => <Input {...p} type="password" autoComplete="off" value={webhook} onChange={(e) => setWebhook(e.target.value)} placeholder={project?.slack_webhook_hint ? `Saved ${project.slack_webhook_hint}. Leave blank to keep it` : 'https://hooks.slack.com/services/…'} className="h-11 font-mono" />}
          </Field>
        )}
        {mode === 'BOT' && (
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Channel ID" error={fieldErrors.slack_channel_id}>
              {(p) => <Input {...p} value={channel} onChange={(e) => setChannel(e.target.value)} placeholder="C0123456789" className="h-11 font-mono" />}
            </Field>
            <Field label="Bot token" error={fieldErrors.slack_bot_token}>
              {(p) => <Input {...p} type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder={project?.slack_bot_token_hint ? `Saved ${project.slack_bot_token_hint}. Leave blank to keep it` : 'xoxb-…'} className="h-11 font-mono" />}
            </Field>
          </div>
        )}
      </fieldset>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : project ? 'Save changes' : 'Create project'}
        </Button>
      </DialogFooter>
    </form>
  )
}
