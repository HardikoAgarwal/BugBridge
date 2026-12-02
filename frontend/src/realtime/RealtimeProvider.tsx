import { useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

import { useAuth } from '@/auth/AuthContext'
import { ensureFreshAccessToken, WS_URL } from '@/lib/api'

export type ConnectionState = 'connecting' | 'live' | 'offline'

const RealtimeContext = createContext<ConnectionState>('offline')

const MAX_BACKOFF_MS = 30_000
const PING_INTERVAL_MS = 25_000

/**
 * One WebSocket per signed-in user. Events are lightweight "something changed" notifications:
 * we invalidate React Query caches and let REST refetch, so permissions are enforced by the API.
 * Later phases map specific events (ticket.created, ticket.updated, ...) to the right query keys.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [state, setState] = useState<ConnectionState>('offline')
  const userId = user?.id

  useEffect(() => {
    if (!userId) return
    let socket: WebSocket | null = null
    let attempts = 0
    let closedByUs = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let pingTimer: ReturnType<typeof setInterval> | undefined

    const connect = async () => {
      setState('connecting')
      const token = await ensureFreshAccessToken()
      if (closedByUs) return
      if (!token) {
        setState('offline')
        return
      }
      socket = new WebSocket(`${WS_URL}/ws/events/?token=${encodeURIComponent(token)}`)
      socket.onopen = () => {
        attempts = 0
        setState('live')
        pingTimer = setInterval(() => socket?.readyState === WebSocket.OPEN && socket.send(JSON.stringify({ type: 'ping' })), PING_INTERVAL_MS)
      }
      socket.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data)
          if (msg.event && msg.event !== 'connected' && msg.event !== 'pong') queryClient.invalidateQueries()
        } catch {
          /* ignore malformed frames */
        }
      }
      socket.onclose = () => {
        clearInterval(pingTimer)
        if (closedByUs) return
        setState('offline')
        attempts += 1
        retryTimer = setTimeout(connect, Math.min(1000 * 2 ** attempts, MAX_BACKOFF_MS))
      }
    }
    connect()

    return () => {
      closedByUs = true
      clearTimeout(retryTimer)
      clearInterval(pingTimer)
      socket?.close()
      setState('offline')
    }
  }, [userId, queryClient])

  return <RealtimeContext.Provider value={state}>{children}</RealtimeContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useConnectionState = () => useContext(RealtimeContext)
