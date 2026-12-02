import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { sessionStore, setSessionExpiredHandler } from '@/lib/api'
import { authApi } from '@/lib/endpoints'
import type { User } from '@/lib/types'

interface AuthState {
  user: User | null
  loading: boolean
  login: (email: string, password: string) => Promise<User>
  /** Replace the cached profile after the user edits it. */
  setUser: (user: User) => void
  logout: () => void
}

const AuthContext = createContext<AuthState | null>(null)

/** Every role lands on its own dashboard. */
export function homeFor(): string {
  return '/'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(Boolean(sessionStore.access))
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!sessionStore.access) return
    authApi
      .me()
      .then(setUser)
      .catch(() => sessionStore.clear())
      .finally(() => setLoading(false))
  }, [])

  const reset = useCallback(() => {
    sessionStore.clear()
    setUser(null)
    queryClient.clear()
  }, [queryClient])

  useEffect(() => {
    setSessionExpiredHandler(() => {
      reset()
      toast.info('Your session expired. Please sign in again.')
    })
  }, [reset])

  const login = useCallback(
    async (email: string, password: string) => {
      const data = await authApi.login(email, password)
      sessionStore.set({ access: data.access, refresh: data.refresh })
      queryClient.clear()
      setUser(data.user)
      return data.user
    },
    [queryClient],
  )

  const value = useMemo<AuthState>(() => ({ user, loading, login, setUser, logout: reset }), [user, loading, login, reset])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
