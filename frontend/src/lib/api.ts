import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios'

export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || 'http://localhost:8000'
export const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined)?.replace(/\/$/, '') || API_URL.replace(/^http/, 'ws')

export interface StoredSession {
  access: string
  refresh: string
}

const STORE_KEY = 'bugbridge.session.v1'

function read(): StoredSession | null {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (raw) return JSON.parse(raw) as StoredSession
  } catch {
    /* corrupt or unavailable storage */
  }
  return null
}

let session: StoredSession | null = read()
const write = () => {
  try {
    if (session) localStorage.setItem(STORE_KEY, JSON.stringify(session))
    else localStorage.removeItem(STORE_KEY)
  } catch {
    /* ignore */
  }
}

export const sessionStore = {
  get access() {
    return session?.access ?? null
  },
  get refresh() {
    return session?.refresh ?? null
  },
  set(next: StoredSession) {
    session = next
    write()
  },
  updateAccess(access: string, refresh?: string) {
    if (!session) return
    session = { access, refresh: refresh ?? session.refresh }
    write()
  },
  clear() {
    session = null
    write()
  },
}

export class ApiError extends Error {
  status: number
  code: string
  details?: Record<string, unknown>

  constructor(message: string, status: number, code: string, details?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }

  /** Field-level validation messages, e.g. { email: "A user with this email already exists." } */
  get fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {}
    if (this.details && typeof this.details === 'object') {
      for (const [key, value] of Object.entries(this.details)) {
        out[key] = Array.isArray(value) ? String(value[0]) : String(value)
      }
    }
    return out
  }
}

export const api = axios.create({ baseURL: `${API_URL}/api/v1`, timeout: 20000 })

/** Calls anyone can make. They never carry a token: a stale one would only make them fail. */
const PUBLIC_PATHS = ['/auth/login', '/auth/refresh']

api.interceptors.request.use((config) => {
  const token = sessionStore.access
  if (token && !PUBLIC_PATHS.some((p) => config.url?.startsWith(p))) config.headers.Authorization = `Bearer ${token}`
  return config
})

let refreshing: Promise<string | null> | null = null
let onSessionExpired: (() => void) | null = null

export function setSessionExpiredHandler(handler: () => void) {
  onSessionExpired = handler
}

async function refreshAccessToken(): Promise<string | null> {
  const refresh = sessionStore.refresh
  if (!refresh) return null
  try {
    const { data } = await axios.post(`${API_URL}/api/v1/auth/refresh/`, { refresh })
    sessionStore.updateAccess(data.access, data.refresh)
    return data.access as string
  } catch {
    return null
  }
}

/** Fresh access token for non-axios clients (WebSocket). */
export async function ensureFreshAccessToken(): Promise<string | null> {
  refreshing = refreshing ?? refreshAccessToken().finally(() => (refreshing = null))
  return refreshing
}

type ErrorBody = { error?: { message?: string; code?: string; details?: Record<string, unknown> } }

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<ErrorBody>) => {
    const original = error.config as (InternalAxiosRequestConfig & { _retried?: boolean }) | undefined
    const isAuthCall = original?.url?.includes('/auth/login') || original?.url?.includes('/auth/refresh')

    if (error.response?.status === 401 && original && !original._retried && !isAuthCall) {
      original._retried = true
      const token = await ensureFreshAccessToken()
      if (token) {
        original.headers.Authorization = `Bearer ${token}`
        return api(original)
      }
      sessionStore.clear()
      onSessionExpired?.()
    }

    if (!error.response) {
      return Promise.reject(new ApiError("Can't reach the server. Check your connection and try again.", 0, 'network_error'))
    }
    const payload = error.response.data?.error
    return Promise.reject(
      new ApiError(payload?.message || 'Something went wrong. Please try again.', error.response.status, payload?.code || 'error', payload?.details),
    )
  },
)

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message
  if (err instanceof Error) return err.message
  return 'Something went wrong. Please try again.'
}
