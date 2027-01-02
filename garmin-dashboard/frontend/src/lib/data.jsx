import { createContext, use, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'

const POLL_MS = 60_000

async function request(path, options) {
  const response = await fetch(`/api${path}`, options)
  if (response.status === 401) window.dispatchEvent(new Event('signed-out'))
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

const SyncContext = createContext(null)
export const useSync = () => use(SyncContext)

/** Fragt den Sync-Status ab. Ändert sich last_sync, laden alle useApi-Aufrufe neu. */
export function SyncProvider({ children }) {
  const [status, setStatus] = useState(null)
  const [busy, setBusy] = useState(false)
  const [offline, setOffline] = useState(false)

  const load = useCallback(async (path, options) => {
    try {
      setStatus(await request(path, options))
      setOffline(false)
    } catch {
      setOffline(true)
    }
  }, [])

  const running = busy || Boolean(status?.running)
  useEffect(() => {
    load('/status')
    const timer = setInterval(() => load('/status'), running ? 3000 : POLL_MS)
    const onVisible = () => document.visibilityState === 'visible' && load('/status')
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load, running])

  const refresh = useCallback(async () => {
    setBusy(true)
    await load('/sync', { method: 'POST' })
    setBusy(false)
  }, [load])

  const value = useMemo(
    () => ({ status, offline, running, refresh, version: `${status?.last_sync}|${offline}` }),
    [status, offline, running, refresh],
  )
  return <SyncContext value={value}>{children}</SyncContext>
}

/** Behält alte Daten, bis neue da sind, damit beim Umschalten nichts springt. */
export function useApi(path) {
  const { version } = useSync()
  const [state, setState] = useState({ data: null, error: null })
  useEffect(() => {
    const controller = new AbortController()
    request(path, { signal: controller.signal })
      .then((data) => setState({ data, error: null }))
      .catch((error) => {
        if (error.name !== 'AbortError') setState((old) => ({ ...old, error }))
      })
    return () => controller.abort()
  }, [path, version])
  return state
}

const subscribe = (callback) => {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}

/** '#/sport/12' → ['sport', '12'] */
export function useRoute() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash)
  return hash.replace(/^#\/?/, '').split('/').filter(Boolean)
}
