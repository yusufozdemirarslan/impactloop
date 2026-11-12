// The only way the UI talks to the server. Data never comes from the client bundle itself.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AnswerDto, AskProgress, AskStreamEvent } from '../../shared/api'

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

/** Told when the server refuses a request with 403: the session may have changed role or account in another tab (AuthContext.tsx, auth-3). */
const refused = new Set<() => void>()
export function onForbidden(listener: () => void) {
  refused.add(listener)
  return () => void refused.delete(listener)
}

/** Told when a Loopy card changed data, so open pages load again (F11). */
const changed = new Set<() => void>()
export function onDataChanged(listener: () => void) {
  changed.add(listener)
  return () => void changed.delete(listener)
}
export function dataChanged() {
  for (const listener of changed) listener()
}

/**
 * Signed out: a request goes to sign in, and back here after, a role switch and the notice's agreement included, as when
 * the session ended in another tab (auth-6), and a page that opens without a session, as Back after Sign out can reopen
 * one (E2E-03). Only the sign-in form's own refusal ("The email or password is incorrect.") stays on its page.
 */
function onRefused(status: number, path: string) {
  if (status === 401 && path !== '/auth/login') redirect('/login')
  if (status === 428) redirect('/welcome')
  if (status === 403) for (const listener of refused) listener()
}

async function readJson<T>(res: Response, path: string): Promise<T> {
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
    onRefused(res.status, path)
    // I5: reviewers paused Loopy's actions since this page loaded, so its metadata and Loopy's lists load again and stop
    // offering what every server would refuse (X3).
    if (json.code === 'ACTION_PAUSED') dataChanged()
    throw new ApiError(res.status, typeof json.error === 'string' ? json.error : 'Something went wrong. Try again.', json)
  }
  return json as T
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
    headers: opts.body === undefined ? undefined : { 'content-type': 'application/json' },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    credentials: 'same-origin',
  })
  return readJson<T>(res, path)
}

/**
 * Asks with progress lines (S3): `onEvent` hears each step and the rules-built card, and this returns the answer. A reply
 * that is not a stream (an error before its first line, a stored reply) reads as api() does; an error line is thrown as
 * one, so a caller's catch cannot tell them apart. A stream that stops with no last line is a failed request.
 */
export async function apiStream(path: string, body: unknown, onEvent: (event: AskProgress) => void): Promise<AnswerDto> {
  const res = await fetch(`/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/x-ndjson' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
  })
  if (!res.headers.get('content-type')?.startsWith('application/x-ndjson')) return readJson<AnswerDto>(res, path)
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffered = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) throw new ApiError(0, 'The server could not be reached. Check your connection and try again.')
    const lines = (buffered + value).split('\n')
    buffered = lines.pop()!
    for (const line of lines) {
      const event = JSON.parse(line) as AskStreamEvent
      if (event.type === 'done') return event.answer
      if (event.type === 'error') {
        onRefused(event.status, path)
        throw new ApiError(event.status, event.error, event)
      }
      onEvent(event)
    }
  }
}

/**
 * The response each GET path last returned in this tab (UX-07), so a page that Back or Forward reopens draws at once, at
 * its full height, while it loads again, and the router can put the reader back where they were on it. Any other way of
 * opening a page loads it afresh, as before. A role switch and Sign out load the app again, which empties it.
 */
const remembered = new Map<string, unknown>()
/** Paths remembered at most, the oldest dropped first. */
const REMEMBERED_PATHS = 60
/** Whether the address last changed by Back or Forward (or the first load, with nothing remembered yet), as main.tsx hears from the router. */
let byHistory = true

/** The router's latest change of address: POP for Back, Forward and the first load, PUSH for a link, REPLACE for a page's own update. */
export function noteHistoryAction(action: string) {
  byHistory = action === 'POP'
}

function remember(path: string, data: unknown) {
  remembered.delete(path)
  remembered.set(path, data)
  if (remembered.size > REMEMBERED_PATHS) remembered.delete(remembered.keys().next().value!)
}

/** What a page that Back or Forward has just opened draws first for a path: its last response, if any. */
const recalled = <T,>(path: string | null) => (path !== null && byHistory ? (remembered.get(path) as T | undefined) : undefined)

/**
 * Loads a GET endpoint with loading, error and reload states. Pass null to skip. `recall: false` never draws a response
 * remembered for Back or Forward: the Ask widget (D165) opens conversations without changing the address, so the last
 * change of address says nothing about them. `live` loads again on dataChanged(), in the background: a failure there keeps
 * the last response, so it never replaces a page or an open form with an error.
 */
export function useApi<T>(path: string | null, { recall = true, live = false }: { recall?: boolean; live?: boolean } = {}) {
  const recalledFor = (p: string | null) => (recall ? recalled<T>(p) : undefined)
  const [data, setData] = useState<T | undefined>(() => recalledFor(path))
  const [error, setError] = useState<ApiError | undefined>(undefined)
  const [loading, setLoading] = useState(path !== null)
  const [tick, setTick] = useState(0)
  const quiet = useRef(false)
  // A path that Back or Forward changes on an open page (another outcome, another conversation) draws its last response
  // in the same render, before the router restores the scroll position; any other change keeps the previous response
  // on screen while the new one loads (UX-16).
  const [drawn, setDrawn] = useState(path)
  if (path !== drawn) {
    setDrawn(path)
    const last = recalledFor(path)
    if (last !== undefined) setData(last)
  }
  const hasData = data !== undefined
  useEffect(() => {
    let current = true
    const background = quiet.current && hasData
    quiet.current = false
    if (path === null) {
      setLoading(false)
      return
    }
    if (!background) {
      setLoading(true)
      setError(undefined)
    }
    api<T>(path)
      .then((d) => {
        remember(path, d)
        if (!current) return
        setData(d)
        setError(undefined)
      })
      .catch((e: unknown) => current && !background && setError(e instanceof ApiError ? e : new ApiError(0, 'The server could not be reached. Check your connection and try again.')))
      .finally(() => current && setLoading(false))
    return () => {
      current = false
    }
  }, [path, tick])
  useEffect(() => {
    if (!live) return
    return onDataChanged(() => {
      quiet.current = true
      setTick((t) => t + 1)
    })
  }, [live])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { data, error, loading, reload }
}
