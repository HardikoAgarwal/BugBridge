import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bug, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { Dropdown } from '@/components/Dropdown'
import { EmptyState, ErrorState, Panel, Skeleton } from '@/components/ds'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Field, FormAlert } from '@/features/auth/fields'
import { ApiError, errorMessage } from '@/lib/api'
import { projectsApi, ticketsApi, type AssigneeInput, type TicketInput } from '@/lib/endpoints'
import { ENVIRONMENT_LABEL, PRIORITY_LABEL, SEVERITY_LABEL, type Environment, type Priority, type Severity } from '@/lib/types'

import { AssigneePicker } from './assignees'
import { FileGrid } from './FileGrid'
import { PRIORITY_HUE, PRIORITY_ICON, SEVERITY_HUE, SEVERITY_ICON } from './ticket-ui'

const PRIORITY_HINT: Record<Priority, string> = { LOW: 'Fix when convenient', MEDIUM: 'Normal queue', HIGH: 'Before the next release', CRITICAL: 'Drop everything' }
const SEVERITY_HINT: Record<Severity, string> = { MINOR: 'Cosmetic, easy workaround', MAJOR: 'Feature broken, workaround exists', BLOCKER: 'Nothing works, or data is lost' }
const MAX_FILES = 5

/**
 * Report or edit a bug on one plain page: a single column of fields in the order you think of them (what it is, where, how bad, evidence, how to
 * reproduce, who works on it). No boxes around each field and no side panels. Editing (`/tickets/:id/edit`) is the same form filled in, with the
 * project locked; people and files are changed on the bug page.
 */
export function ReportBugPage() {
  const editId = Number(useParams().id) || null
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [search] = useSearchParams()
  const projects = useQuery({ queryKey: ['projects', 'active'], queryFn: () => projectsApi.list({ is_archived: false }) })
  const existing = useQuery({ queryKey: ['tickets', 'detail', editId], queryFn: () => ticketsApi.get(editId!), enabled: !!editId, retry: false })

  const [projectId, setProjectId] = useState<number | null>(Number(search.get('project')) || null)
  const [assignees, setAssignees] = useState<AssigneeInput[]>([])
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState<Priority>('MEDIUM')
  const [severity, setSeverity] = useState<Severity>('MAJOR')
  const [environment, setEnvironment] = useState<Environment>('')
  const [steps, setSteps] = useState('')
  const [expected, setExpected] = useState('')
  const [actual, setActual] = useState('')
  const [build, setBuild] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [loadedFor, setLoadedFor] = useState<number | null>(null)

  // Prefill once when editing.
  if (existing.data && loadedFor !== existing.data.id) {
    const t = existing.data
    setLoadedFor(t.id)
    setProjectId(t.project.id); setTitle(t.title); setDescription(t.description); setPriority(t.priority); setSeverity(t.severity)
    setEnvironment(t.environment); setSteps(t.steps_to_reproduce); setExpected(t.expected_result); setActual(t.actual_result); setBuild(t.build_version)
  }

  const previews = useMemo(() => files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined)), [files])
  useEffect(() => () => previews.forEach((u) => u && URL.revokeObjectURL(u)), [previews])
  const project = projects.data?.find((p) => p.id === projectId) ?? null
  const addFiles = (list: File[]) => {
    if (files.length + list.length > MAX_FILES) toast.message(`Up to ${MAX_FILES} files per bug. Extra files were left out.`)
    setFiles([...files, ...list].slice(0, MAX_FILES))
  }

  const save = useMutation({
    mutationFn: async () => {
      const data: TicketInput = {
        title: title.trim(), description: description.trim(), priority, severity, environment,
        steps_to_reproduce: steps.trim(), expected_result: expected.trim(), actual_result: actual.trim(), build_version: build.trim(),
      }
      if (editId) return ticketsApi.update(editId, data)
      const created = await ticketsApi.create({ ...data, project: projectId!, assignees: assignees.map((a) => ({ ...a, label: a.label.trim() })) })
      if (files.length) {
        // The bug is already reported; a failed upload shouldn't make it look like it wasn't.
        await ticketsApi.attach(created.id, files).catch((e) => toast.error(`${created.key} was reported, but the files didn't upload: ${errorMessage(e)}`))
      }
      return created
    },
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: ['tickets'] })
      qc.invalidateQueries({ queryKey: ['projects'] })
      toast.success(editId ? `${t.key} updated` : `${t.key} reported`)
      navigate(`/tickets/${t.id}`)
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
    if (!projectId) return setFieldErrors({ project: 'Choose a project.' })
    save.mutate()
  }

  if (editId && existing.isLoading) return <div className="w-full space-y-4 pt-8"><Skeleton className="h-10 w-60" /><Skeleton className="h-64 w-full" /></div>
  if (editId && existing.error) {
    return existing.error instanceof ApiError && existing.error.status === 404
      ? <EmptyState icon={Bug} title="Bug not found" action={<Button asChild variant="outline"><Link to="/tickets">Back to tickets</Link></Button>} />
      : <ErrorState error={existing.error} onRetry={() => existing.refetch()} />
  }

  const key = existing.data?.key
  const ready = !!title.trim() && !!description.trim() && !!projectId

  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-4xl pb-10">
      <nav aria-label="Breadcrumb" className="flex h-9 items-center pb-3">
        <ol className="flex min-w-0 items-center gap-1.5 text-sm">
          <li><Link to="/tickets" className="font-medium text-ink-2 hover:text-ink">Tickets</Link></li>
          <li aria-hidden className="text-ink-3"><ChevronRight className="size-3.5" /></li>
          {editId && <><li><Link to={`/tickets/${editId}`} className="font-mono font-medium text-ink-2 hover:text-ink">{key}</Link></li><li aria-hidden className="text-ink-3"><ChevronRight className="size-3.5" /></li></>}
          <li className="font-semibold text-ink" aria-current="page">{editId ? 'Edit' : 'New bug'}</li>
        </ol>
      </nav>

      <h1 className="mt-2 text-[28px] leading-9 font-semibold tracking-tight">{editId ? `Edit ${key}` : 'Report a bug'}</h1>
      <p className="mt-1 mb-8 text-ink-2">{editId ? 'Change what developers see.' : 'Give developers what they need to reproduce it.'}</p>
      <FormAlert message={error && Object.keys(fieldErrors).length === 0 ? error : null} />

      <Panel className="space-y-8 p-6 sm:p-8">
        <Field label="Title" error={fieldErrors.title}>
          {(p) => <Input {...p} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} required autoFocus placeholder="Short summary, e.g. Checkout returns 500 for saved cards" className="h-12 text-base" />}
        </Field>

        <Field label="Description" error={fieldErrors.description} hint="What went wrong, and who or what it affects.">
          {(p) => <Textarea {...p} rows={6} value={description} onChange={(e) => setDescription(e.target.value)} required className="min-h-36 text-base leading-7" />}
        </Field>

        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Project" error={fieldErrors.project}>
            {(p) => (
              <Dropdown
                {...p} value={projectId} disabled={!!editId} placeholder={projects.isLoading ? 'Loading…' : 'Choose…'} onChange={(v) => { setProjectId(v); setAssignees([]) }}
                options={(editId ? [{ id: existing.data!.project.id, name: existing.data!.project.name, key: existing.data!.project.key }] : (projects.data ?? [])).map((pr) => ({ value: pr.id, label: pr.name, hint: pr.key }))}
              />
            )}
          </Field>
          <Field label="Priority">
            {(p) => (
              <Dropdown
                {...p} value={priority} onChange={(v) => v && setPriority(v)}
                options={(Object.keys(PRIORITY_LABEL) as Priority[]).map((k) => ({ value: k, label: PRIORITY_LABEL[k], hint: PRIORITY_HINT[k], hue: PRIORITY_HUE[k], icon: PRIORITY_ICON[k] }))}
              />
            )}
          </Field>
          <Field label="Severity">
            {(p) => (
              <Dropdown
                {...p} value={severity} onChange={(v) => v && setSeverity(v)}
                options={(Object.keys(SEVERITY_LABEL) as Severity[]).map((k) => ({ value: k, label: SEVERITY_LABEL[k], hint: SEVERITY_HINT[k], hue: SEVERITY_HUE[k], icon: SEVERITY_ICON[k] }))}
              />
            )}
          </Field>
        </div>

        {!editId && (
          <div className="space-y-2">
            <p className="text-[13px] font-semibold text-ink">Screenshots and files <span className="font-normal text-ink-3">(optional)</span></p>
            <FileGrid
              label="Files" onAdd={addFiles}
              items={files.map((f, i) => ({ key: `${f.name}${i}`, name: f.name, size: f.size, image: f.type.startsWith('image/'), src: previews[i], onRemove: () => setFiles(files.filter((_, j) => j !== i)) }))}
            />
          </div>
        )}

        <Field label="Steps to reproduce" optional>
          {(p) => <Textarea {...p} rows={4} value={steps} onChange={(e) => setSteps(e.target.value)} placeholder={'1. Open the app\n2. Go to checkout\n3. Pay with a saved card'} className="text-base leading-7" />}
        </Field>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Expected result" optional>{(p) => <Textarea {...p} rows={3} value={expected} onChange={(e) => setExpected(e.target.value)} className="text-base leading-7" />}</Field>
          <Field label="Actual result" optional>{(p) => <Textarea {...p} rows={3} value={actual} onChange={(e) => setActual(e.target.value)} className="text-base leading-7" />}</Field>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Environment" optional>
            {(p) => (
              <Dropdown
                {...p} value={environment || null} anyLabel="Not specified" onChange={(v) => setEnvironment(v ?? '')}
                options={(Object.keys(ENVIRONMENT_LABEL) as Exclude<Environment, ''>[]).map((k) => ({ value: k, label: ENVIRONMENT_LABEL[k] }))}
              />
            )}
          </Field>
          <Field label="Build / version" optional>{(p) => <Input {...p} value={build} onChange={(e) => setBuild(e.target.value)} placeholder="v2.4.1 or commit" className="h-10" />}</Field>
        </div>

        {!editId && (
          <div className="space-y-3">
            <div>
              <p className="text-[13px] font-semibold text-ink">Who works on it <span className="font-normal text-ink-3">(optional)</span></p>
              <p className="text-[13px] text-ink-3">Tick one developer, or several if frontend and backend both need to act. Nobody ticked means any developer on the project can pick it up.</p>
            </div>
            {!project ? <p className="text-sm text-ink-3">Choose a project to see its developers.</p> : <AssigneePicker members={project.members} value={assignees} onChange={setAssignees} />}
          </div>
        )}
      </Panel>

      <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
        {(!projectId || !title.trim() || !description.trim()) && <p className="mr-auto text-[13px] text-ink-3">{!projectId ? 'Choose a project to continue.' : 'Add a title and a description.'}</p>}
        <Button type="button" variant="outline" onClick={() => navigate(editId ? `/tickets/${editId}` : '/tickets')}>Cancel</Button>
        <Button type="submit" disabled={save.isPending || !ready}>{save.isPending ? 'Saving…' : editId ? 'Save changes' : 'Report bug'}</Button>
      </div>
    </form>
  )
}
