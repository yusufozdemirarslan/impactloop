// Ask's addresses (D165). /ask is no longer a page of its own: /ask, /ask?c=<id>, /ask?q=<text>, a review notice's
// /ask?c=<id>&turn=<n>, a quarter's briefing notice's /ask?briefing=<quarter> (F8) and /ask?mode=log&q=<text> (J2) open
// the Ask widget, at that conversation, with that text typed in (in logging mode) or with that quarter's briefing.

/** Conversation ids are the server's UUIDs. */
export const CONVERSATION_ID = /^[a-f0-9-]{36}$/
/** Quarter ids, as the calendar writes them (2026Q4). */
const QUARTER_ID = /^\d{4}Q[1-4]$/
/** The longest question the box takes. */
export const QUESTION_MAX = 500
/** The longest description the box takes in logging mode: the no-store fill's limit (server/agent/logFill.ts), so a long dictation (J1) is not cut short. */
export const DESCRIPTION_MAX = 600

/** What an /ask address asks the widget for. */
export interface AskAddress {
  /** The conversation to open (?c=), when the address names one the server could hold. */
  conversation: string | null
  /** Text typed into the question box for the asker (?q=, from Home's Start here card or a link from elsewhere), never sent. */
  draft: string | null
  /** The quarter whose briefing to show (?briefing=, the bell's notice after a quarter add, C2). */
  briefing: string | null
  /** J2: the box opens in logging mode (?mode=log, exactly), so a link from an email or a calendar opens a request to log. */
  logging: boolean
}

/** Reads an /ask address's query. A review notice's &turn= needs nothing more once its conversation is open. */
export function readAskAddress(search: string): AskAddress {
  const params = new URLSearchParams(search)
  const id = params.get('c')
  const logging = params.get('mode') === 'log'
  const draft = (params.get('q') ?? '').trim().slice(0, logging ? DESCRIPTION_MAX : QUESTION_MAX)
  const briefing = params.get('briefing')
  return { conversation: id && CONVERSATION_ID.test(id) ? id : null, draft: draft || null, briefing: briefing && QUARTER_ID.test(briefing) ? briefing : null, logging }
}
