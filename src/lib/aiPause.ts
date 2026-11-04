// Whether the AI is paused before anything is asked or described (B17): GET /api/ai/status says why, as far as the server
// knows without calling the model, and Ask and the Log form say so as they open, each in its own words for the cause
// (shared/ai.ts).
import { useEffect, useState } from 'react'
import type { AiPauseReason } from '../../shared/ai'
import type { AiStatusDto } from '../types'
import { api } from './api'

/** Why the AI is paused as the page opens: null while the status loads, when it is not paused, or when it cannot be read. */
export function useAiPause() {
  const [reason, setReason] = useState<AiPauseReason | null>(null)
  useEffect(() => {
    let live = true
    api<AiStatusDto>('/ai/status')
      .then((status) => {
        if (live && status.paused) setReason(status.reason)
      })
      // A status that cannot be read warns of nothing: a question or a fill still says why it failed.
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  return reason
}
