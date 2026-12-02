import { Loader2 } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'

import { useAuth } from '@/auth/AuthContext'
import { Button } from '@/components/ui/button'

import { AuthLayout } from './AuthLayout'
import { FormAlert, PasswordField, TextField } from './fields'
import { friendlyError } from './errors'

/** Sign in, and nothing else. QA, developers and super admins share this page; accounts are created by a super admin. */
export function LoginPage() {
  const { user, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const from = (location.state as { from?: string } | null)?.from

  if (user) return <Navigate to={from ?? '/'} replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    const errs: { email?: string; password?: string } = {}
    if (!email.trim()) errs.email = 'Enter your email address.'
    else if (!/^\S+@\S+\.\S+$/.test(email.trim())) errs.email = 'That does not look like an email address.'
    if (!password) errs.password = 'Enter your password.'
    setFieldErrors(errs)
    if (errs.email) return emailRef.current?.focus()
    if (errs.password) return passwordRef.current?.focus()
    setBusy(true)
    try {
      await login(email.trim(), password)
      navigate(from ?? '/', { replace: true })
    } catch (err) {
      setError(friendlyError(err))
      setBusy(false)
    }
  }

  return (
    <AuthLayout title="Welcome back" subtitle="Sign in to continue.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <FormAlert message={error} />
        <TextField ref={emailRef} label="Email" type="email" autoComplete="email" inputMode="email" placeholder="you@company.com" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} error={fieldErrors.email} />
        <PasswordField ref={passwordRef} label="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={fieldErrors.password} />
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          {busy && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden />}
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </AuthLayout>
  )
}
