// The only way the UI talks to the server. Data never comes from the client bundle itself.
import { useCallback, useEffect, useState } from 'react'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: Record<string, unknown> = {},
  ) {
    super(message)
  }
}

function redirect(path: string) {
  const here = window.location.pathname + window.location.search
  if (!window.location.pathname.startsWith(path)) window.location.assign(`${path}?next=${encodeURIComponent(here)}`)
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
    headers: opts.body === undefined ? undefined : { 'content-type': 'application/json' },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    credentials: 'same-origin',
  })
  if (res.status === 204) return undefined as T
  let json: Record<string, unknown> = {}
  try {
    json = (await res.json()) as Record<string, unknown>
  } catch {
    // An error page may not be JSON, but a success whose body could not be read (for example a request cut
    // off by leaving the page) is a failed request, never empty data.
    if (res.ok) throw new ApiError(0, 'The server could not be reached. Check your connection and try again.')
  }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) redirect('/login')
    if (res.status === 428) redirect('/welcome')
    throw new ApiError(res.status, typeof json.error === 'string' ? json.error : 'Something went wrong. Try again.', json)
  }
  return json as T
}

/** Loads a GET endpoint with loading, error and reload states. Pass null to skip. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | undefined>(undefined)
  const [error, setError] = useState<ApiError | undefined>(undefined)
  const [loading, setLoading] = useState(path !== null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let live = true
    if (path === null) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError(undefined)
    api<T>(path)
      .then((d) => live && setData(d))
      .catch((e: unknown) => live && setError(e instanceof ApiError ? e : new ApiError(0, 'The server could not be reached. Check your connection and try again.')))
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [path, tick])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { data, error, loading, reload }
}
