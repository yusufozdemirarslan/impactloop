import { createContext, Fragment, memo, useContext, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from 'react'
import { Link, useLocation } from 'react-router'
import { AlertCircle, ChevronDown, EyeOff, Info, Loader2, PauseCircle, Plus, ShieldAlert, Trash2, Undo2 } from 'lucide-react'
import { measureMeta, OUTCOMES, PLAYBOOK_MIN, type AgendaDto, type AnswerDto, type AnswerLink, type AnswerVerdict, type AskHistoryDto, type AskProgress, type BriefingDto, type CapabilitiesDto, type ConversationsDto, type DeletedConversationDto, type InterventionChart, type InterventionsDto, type MetaDto, type PendingActionDto, type ShownAssessment } from '../../types'
import { useAiPause } from '../../lib/aiPause'
import { api, ApiError, apiStream, useApi } from '../../lib/api'
import { entriesNamed, entryAsked, namedLinks, recognize, type GoLink } from '../../lib/commands'
import { formatDate, joinWords, plural } from '../../lib/format'
import { usePageHandlers } from '../../lib/pageBridge'
import { confirmWidgetDiscard } from '../../lib/unsaved'
import { wholeDates } from '../../lib/wholeDates'
import { AI_PAUSE_REASONS, ASK_PAUSED, ASK_STEPS } from '../../../shared/ai'
import { attentionLink } from '../../../shared/attention'
import { BRIEFING_TEXT, capabilityText, CLOSES_TEXT, followUps, isCapabilityQuestion, RESULT_CHANGED_NOTE, SCENE_TEXT, sceneTeam } from '../../../shared/briefing'
import { formatLongDate } from '../../../shared/dates'
import { nextStepLinks, type NextStepEntry } from '../../../shared/links'
import { useAuth } from '../layout/AuthContext'
import { FooterNote } from '../layout/FooterContent'
import { LoopMark } from '../layout/Logo'
import { FieldError, fieldErrorId, useFocusAfterRender } from '../ui/fields'
import { Button, buttonColors, Card, Chip, cx, SuppressedPanel, tabPanelProps, Tabs, TEXT_ACTION, TextLink } from '../ui/primitives'
import { EmptyState, ErrorState, LoadingState } from '../ui/states'
import { useToast } from '../ui/Toast'
import { CaveatsList, ConfidenceMeter, DiscussionQuestions, explanationSourceLabel, NextStepCard, RateFlag, ResultLineRow, ShowYourWork, TierBadge, VerdictBadge, VerdictCard } from '../ui/verdict'
import { BeforeAfterChart, TrendChart, VerdictBars } from '../charts/charts'
import { CONVERSATION_ID, DESCRIPTION_MAX, QUESTION_MAX } from './address'
import { useAskWidget } from './AskWidget'
import { Briefing, useSummaryTap } from './Briefing'
import { AGENDA_ROWS, CheckInRowsProvider, InlineCheckIns, useAgendaRowCount, useCheckInRows, WithoutCheckInRows } from './CheckInRows'
import { DESCRIBE_MIN, LogReplyView, requestLog, type LogReply } from './LogRequest'
import { AnswerCard, LINK_TARGET } from './ProposalCard'
import { briefLink, CategorizeBlock, ChangesBlock, changedThroughLoopy, Collapsible, GoBlock, PortfolioBlock, SceneBlock, TimelineBlock } from './RulesCards'

// Ask's conversation, as the Ask widget shows it (D165): the Ask page's content and behavior, moved here when Ask left the
// top bar. One instance is mounted when the widget first opens and stays mounted while it is closed, so the conversation,
// the draft, a typed flag reason and an answer still on its way all survive closing, the switch between the compact and
// the full view, and page changes. The view only changes classes: the layout follows the widget's width (the named
// container "ask"), not the window's.

// The open conversation is remembered per user and role in this browser, so a returning asker sees reviewer outcomes
// (such as a retraction) on the answers they asked. The server keeps every conversation until its asker deletes it (D171);
// "Your conversations" reopens them.
const storageKey = (userId: number, role: string) => `impactloop.ask.conversation.${userId}.${role}`
/** Conversations listed before "Show more", as on Home's "Needs attention". */
const CONVERSATION_LIMIT = 5
/** The shortest question the server answers. */
const QUESTION_MIN = 3
/** The question box's message, under it, while a question is too short (UX-06). */
const SHORT_ID = fieldErrorId('ask', 'question')
/** Your conversations, of which each layout keeps a copy (D168). */
const LIST = 'section[aria-label="Your conversations"]'
/** Ask again for an answer's question, from inside a memoized answer (A5), as A1's check-in rows reach it. */
const AskAgain = createContext<(question: string, sent?: Sent) => void>(() => undefined)
/** A4's tapped choice, sent by its id; P2's Remove, which asks without the page in view. */
/** `toModel`: "Ask Loopy instead" (P4), past the fixed rules' links. */
type Sent = { pick?: string; page?: false; toModel?: true }
/** The newest turn's id: only its clarifying question's choices can be tapped (A4), and only its page removed (P2). */
const Newest = createContext<number | null>(null)
/** N3 (b): a manager's live starters (none while reviewers pause actions) and the rules' reader a tap sends one to. */
const Starters = createContext<{ texts: string[]; run: (text: string) => void; busy: boolean }>({ texts: [], run: () => undefined, busy: false })
/** X7: Loopy's logging mode, opened from inside a memoized answer with the words to describe typed in, never sent. */
const LogWith = createContext<(text: string) => void>(() => undefined)

/** N3 (c): "New in Loopy" is shown once per person in this browser (not per role, as Home's Start here card). */
const newInLoopyKey = (userId: number) => `impactloop.loopy.new.${userId}`
function newInLoopyShown(userId: number) {
  try {
    return window.localStorage.getItem(newInLoopyKey(userId)) === 'shown'
  } catch {
    return false
  }
}

function readConversation(key: string): string | null {
  try {
    const id = window.localStorage.getItem(key)
    return id && CONVERSATION_ID.test(id) ? id : null
  } catch {
    return null
  }
}

function saveConversation(key: string, id: string | null) {
  try {
    if (id) window.localStorage.setItem(key, id)
    else window.localStorage.removeItem(key)
  } catch {
    // Storage blocked: the conversation simply is not restored next time.
  }
}

/** History rows and fresh answers merged by id, oldest first (chat order). History wins: it carries reviewer outcomes. */
function mergeTurns(history: AnswerDto[], local: AnswerDto[]) {
  const byId = new Map<number, AnswerDto>()
  for (const t of local) byId.set(t.id, t)
  for (const t of history) byId.set(t.id, { ...byId.get(t.id), ...t })
  return [...byId.values()].sort((a, b) => a.id - b.id)
}

/** The widget's views. Compact is the small window; expanded covers the page; full is the whole screen of a phone. */
export type AskView = 'compact' | 'expanded' | 'full'

/** A conversation to open, a question to type in or a quarter's briefing to show, from an /ask address or link (src/components/ask/address.ts). */
export interface AskRequest {
  id: number
  conversation: string | null
  draft: string | null
  briefing: string | null
  logging: boolean
}

/** What the widget asks of the conversation. */
export interface AskChatHandle {
  /** Puts focus in the question box, without scrolling, and shows the newest turn. */
  focusBox(): void
  /** Shows the newest turn: the question box at the bottom, or the start of an answer taller than the window. */
  showNewest(): void
}

export function AskChat({
  view,
  chat,
  visit,
  request,
  scroller,
  onAnswer,
  ref,
}: {
  view: AskView
  /**
   * The small window, and the full screen on a phone (under 640 px wide), read as a chat (D168): the title, the greeting
   * with the suggested questions and earlier conversations under it, the conversation, and the question box docked at
   * the window's foot, last in reading and Tab order. A covering view 640 px or wider keeps the Ask page's layout.
   */
  chat: boolean
  /** Changes each time the widget opens: suggestions, conversations, the open conversation and the AI status load again,
   *  and the last question's outcome is cleared, as each visit to the Ask page used to. */
  visit: number
  request: AskRequest | null
  /** The widget's scroll box: the conversation scrolls there, never the page underneath. */
  scroller: RefObject<HTMLDivElement | null>
  /** An answer arrived (the widget marks it when it is closed). */
  onAnswer: () => void
  ref?: Ref<AskChatHandle>
}) {
  const { user, meta } = useAuth()
  const actions = [user.screens.includes('checkins') && 'record check-ins', user.screens.includes('log') && 'prepare log entries for you to check'].filter((a) => a !== false)
  const toast = useToast()
  const compact = view === 'compact'
  const phone = chat && view === 'full'
  const key = storageKey(user.id, user.role)
  // A link names the conversation to open (?c=, a review notice); otherwise the one last open here in this role reopens.
  const [initialId] = useState(() => request?.conversation ?? readConversation(key))
  const [conversationId, setConversationId] = useState<string | null>(initialId)
  // The conversation on screen, which the requests below and an answer on its way read between renders.
  const current = useRef<string | null>(initialId)
  // The conversation whose stored turns are shown: one reopened from storage, a link or the list (a new one has none yet).
  const [opened, setOpened] = useState<string | null>(initialId)
  // Opened without a change of address, so a response remembered for Back or Forward never stands in for a fresh one.
  const history = useApi<AskHistoryDto>(opened ? `/ask/history?conversationId=${encodeURIComponent(opened)}` : null, { recall: false })
  // P5: the suggestions follow the page in view, read as Loopy opens and, while it shows, on a page change (below).
  const { pathname } = useLocation()
  const [at, setAt] = useState(pathname)
  const suggestions = useApi<{ suggestions: string[] }>(`/ask/suggestions?at=${encodeURIComponent(at)}`, { recall: false })
  // C1: what needs the asker, built by rules; it loads again after a Loopy save, as the pages do (F11).
  const agenda = useApi<AgendaDto>('/ask/agenda', { recall: false, live: true })
  const conversations = useApi<ConversationsDto>('/ask/conversations', { recall: false })
  // N3 (a): what the role may ask Loopy to change, from the table the server enforces, and a manager's starters.
  const capabilities = useApi<CapabilitiesDto>('/ask/capabilities', { recall: false, live: true })
  // N3 (c): what is new, said once instead of asking anyone to accept the data-use notice again. Set as Loopy mounts and
  // kept until the page next loads, so the lists and answers never move under the reader; noted at once in this browser.
  const [newInLoopy] = useState(() => !newInLoopyShown(user.id))
  useEffect(() => {
    if (!newInLoopy) return
    try {
      window.localStorage.setItem(newInLoopyKey(user.id), 'shown')
    } catch {
      // Storage blocked: the note shows again next time.
    }
  }, [])
  // I4: this session's cards, so "What I changed through Loopy" shows once something changed.
  const mine = useApi<{ actions: PendingActionDto[] }>('/ask/actions', { recall: false, live: true })
  // C2: the quarter briefing the bell's notice asked for (?briefing=), shown ahead of what needs the asker, read live.
  const [briefing, setBriefing] = useState<string | null>(request?.briefing ?? null)
  const briefingState = useApi<BriefingDto>(briefing ? `/ask/briefing?quarter=${briefing}` : null, { recall: false, live: true })
  const summaryTap = useSummaryTap()
  const [showAllBriefing, setShowAllBriefing] = useState(false)
  // The briefing comes into view once it has loaded after its notice was opened, wherever the conversation was.
  const revealBriefing = useRef(!!request?.briefing)
  const briefingRef = useRef<HTMLElement>(null)
  // useApi keeps the last response while the next loads, so the one on screen when another conversation opened never
  // counts again: reopening a conversation waits for its turns as they are now.
  const [superseded, setSuperseded] = useState<AskHistoryDto | undefined>(undefined)

  const [turns, setTurns] = useState<AnswerDto[]>([])
  // B1: the box sends a description to the no-store AI fill instead of a question, until a card or a date question comes
  // back. Its turns are local, never stored: each sits after the turn that was newest when it was sent (`after`, 0 for
  // none), with a negative key of its own, and goes with the conversation on screen.
  const [logging, setLogging] = useState(false)
  // I5: reviewers paused Loopy's actions: no logging mode, as nothing it made could be saved. The metadata loads again
  // whenever the server refuses a card as paused, so a mode open before the pause ends with it (X3).
  const actionsPaused = meta.modes.pauseActions
  useEffect(() => {
    if (actionsPaused) setLogging(false)
  }, [actionsPaused])
  // J2: an /ask?mode=log link opens this mode, for a role that may log; after the first layout, once the scroll box is
  // set, so the docked box takes its place below the starters as a tap on "Log an intervention" does (S5b-17).
  useEffect(() => {
    if (request?.logging && user.screens.includes('log') && !actionsPaused) setLogging(true)
  }, [])
  // N3 (a): "What can you do?" is answered here too, as a local turn ("said") with no model call and nothing stored.
  // G1 and G3: an HR business partner's rules-only cards open the same way, as a local turn read live from the server.
  // P6: a team review scene, the same way, for the scene's own request or its starter on a team's page. P4: links for a
  // plain request to go somewhere.
  const [logTurns, setLogTurns] = useState<{ key: number; after: number; text: string; starter?: boolean; reply: LogReply | { kind: 'said'; text: string } | { kind: 'portfolio' } | { kind: 'categorize' } | { kind: 'changes' } | { kind: 'scene'; teamId: string } | { kind: 'go'; links: GoLink[] } }[]>([])
  // Keys from -3 down: -1 and -2 are the agenda's and the briefing's places for check-in cards (CheckInRows).
  const logKeys = useRef(2)
  // The answer on its way (S3): the step it has reached and, once the code check has passed, the rules-built card.
  const [pending, setPending] = useState<{ step: string; card: AnswerDto | null } | null>(null)
  // A question handed over in a link (?q=, from Home's Start here card) is typed in for the asker, never sent.
  const [draft, setDraft] = useState(() => request?.draft ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [paused, setPaused] = useState<string | null>(null)
  // The question a pause refused, whose teams and entries the paused panel links to (X12).
  const [pausedFor, setPausedFor] = useState('')
  // Why the AI is paused as Ask opens, from what the server knows without calling the model (B17): shown as a question's
  // pause is, until a question is asked, whose own outcome takes its place. The box stays open for a retry.
  const pausedOnOpen = useAiPause(visit)
  const [askedHere, setAskedHere] = useState(false)
  const pauseMessage = paused ?? (pausedOnOpen && !askedHere ? ASK_PAUSED[pausedOnOpen] : null)
  // N2: at the month's or the day's limit every question is refused, stored answers too, so a suggestion would surely fail;
  // under the other pauses a stored answer still returns, so the suggestions stay (D140).
  const pauseReason = AI_PAUSE_REASONS.find((r) => ASK_PAUSED[r] === pauseMessage)
  const suggestionsOff = pauseReason === 'limit' || pauseReason === 'day'
  // A question too short to send keeps its message under the box until it is long enough, or until a question is sent.
  const [shortChecked, setShortChecked] = useState(false)
  const shortest = logging ? DESCRIBE_MIN : QUESTION_MIN
  const tooShort = shortChecked && draft.trim().length < shortest
  const focusAfterRender = useFocusAfterRender()
  const [latestId, setLatestId] = useState<number | null>(null)
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const latestRef = useRef<HTMLElement>(null)
  // Counts switches to another conversation, so an answer still pending for an earlier conversation never lands in this
  // thread.
  const switches = useRef(0)
  // The widget has gone (Sign out or a role switch reloads the app): an answer still pending then becomes the
  // conversation Ask reopens next, as the conversation last open here.
  const closed = useRef(false)
  useEffect(() => {
    closed.current = false
    return () => {
      closed.current = true
    }
  }, [])

  // Only the opened conversation's own turns count, loaded since it was opened.
  const loaded = history.data && history.data !== superseded && history.data.conversationId === opened ? history.data : undefined
  // Merged again only when the stored or new turns change, never on a keystroke in the question box, so each answer keeps
  // the object it was drawn from and is not drawn again (UX-16).
  const thread = useMemo(() => mergeTurns(loaded?.turns ?? [], turns), [loaded, turns])
  const loadingHistory = !!opened && !loaded && !history.error
  const newest = thread[thread.length - 1]
  const awaitingClarification = newest?.answerType === 'clarify' && !newest.retracted
  const asked = new Set(thread.map((t) => t.question))
  // A conversation is under way (or reopened with hidden turns), so it can be set aside for a new one.
  const started = thread.length > 0 || !!loaded?.hidden

  // Where a smooth scroll placing an answer is going, until it ends (scrollend, or a second later where browsers lack it).
  const smoothTo = useRef<number | null>(null)
  const smoothEnds = useRef(0)
  // The suggestions and earlier conversations above the turns in a chat (see the observer below), and their height when
  // the conversation's place was last set: null while nothing is laid out, as in the closed window (loopy-1).
  const startersRef = useRef<HTMLDivElement>(null)
  const startersAt = useRef<number | null>(null)
  /** Scrolls the widget's box to `top`, smoothly unless the reader asked for reduced motion. */
  const scrollBoxTo = (box: HTMLElement, top: number, smooth: boolean) => {
    const animate = smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.clearTimeout(smoothEnds.current)
    smoothTo.current = animate ? Math.max(0, top) : null
    if (animate) smoothEnds.current = window.setTimeout(() => (smoothTo.current = null), 1000)
    box.scrollTo({ top: Math.max(0, top), behavior: animate ? 'smooth' : 'auto' })
    // Every placement measures the layout as it is now, so a change of the starters' height not yet reported is already in
    // it: the observer counts only what changes after this.
    startersAt.current = startersRef.current && box.getClientRects().length ? startersRef.current.offsetHeight : null
  }

  /** Scrolls the widget's box so `el` shows: its top under the box's top, or its bottom at the box's bottom. */
  const reveal = (el: Element | null | undefined, block: 'start' | 'end', smooth: boolean) => {
    const box = scroller.current
    if (!el || !box) return
    const b = box.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    scrollBoxTo(box, block === 'start' ? box.scrollTop + r.top - b.top - 16 : box.scrollTop + r.bottom - b.bottom, smooth)
  }

  /**
   * The newest turn, just above the question box docked at the bottom; an answer taller than the room above the box shows
   * from its start. Measured from the conversation's end rather than the box, which, docked, always sits at the bottom.
   */
  const showNewest = () => {
    const box = scroller.current
    const form = formRef.current
    if (!box || !form) return
    const articles = box.querySelectorAll('section[aria-label="Conversation"] article')
    const last = articles[articles.length - 1]
    // The message list's end: on the full screen the footer's statement follows it, ahead of the box.
    const end = listRef.current
    // With no turn yet the conversation opens at its top; in logging mode, at its end instead, where the docked box, taller
    // by its logging line, stands in its own place below the starters and covers none of them (S5b-17).
    if (!last || !end) {
      scrollBoxTo(box, logging ? box.scrollHeight : 0, false)
      return
    }
    if (last.getBoundingClientRect().height > box.clientHeight - form.offsetHeight - 32) reveal(last, 'start', false)
    else scrollBoxTo(box, box.scrollTop + end.getBoundingClientRect().bottom - (box.getBoundingClientRect().bottom - form.offsetHeight), false)
  }

  useImperativeHandle(ref, () => ({
    focusBox() {
      boxRef.current?.focus({ preventScroll: true })
      showNewest()
    },
    showNewest,
  }))

  // The question box stays at the bottom of every view while the conversation scrolls, as in any chat, so the box's scroll
  // padding keeps a control brought into focus clear of it (WCAG 2.4.11). The widget's scroll box takes the room measured
  // here (--ask-dock) as its scroll padding while focus is outside the box (AskWidget, D182). A passive effect: on the
  // first opening the widget's scroll box mounts with this chat and gets its ref only after the chat's layout effects have
  // run.
  useEffect(() => {
    const box = scroller.current
    const form = formRef.current
    if (!box || !form) return
    const pad = () => box.style.setProperty('--ask-dock', `${form.offsetHeight + 12}px`)
    pad()
    const resized = new ResizeObserver(pad)
    resized.observe(form)
    return () => {
      resized.disconnect()
      box.style.removeProperty('--ask-dock')
    }
  }, [scroller])

  // A conversation opened from storage, a link or the list shows its newest turn once its turns have loaded.
  const scrollFor = useRef<string | null>(initialId)
  useEffect(() => {
    if (!loaded || scrollFor.current !== loaded.conversationId) return
    const frame = requestAnimationFrame(() => {
      scrollFor.current = null
      if (loaded.turns.length || loaded.hidden) showNewest()
    })
    return () => cancelAnimationFrame(frame)
  }, [loaded])

  // The answer on its way comes into view as its stream starts; a later line never moves a reader who has scrolled up.
  const answering = pending !== null
  useEffect(() => {
    if (answering) showNewest()
  }, [answering])

  // A new answer comes into view whole, as in any chat: from its start when it is taller than the room above the docked
  // question box, otherwise ending just above the box. One already in full view stays where it is.
  useEffect(() => {
    const el = latestRef.current
    const box = scroller.current
    if (latestId === null || !el || !box) return
    const b = box.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const form = formRef.current?.offsetHeight ?? 0
    if (r.top >= b.top && r.bottom <= b.bottom - form) return
    if (r.height > box.clientHeight - form - 32) {
      reveal(el, 'start', true)
      return
    }
    scrollBoxTo(box, box.scrollTop + r.bottom - (b.bottom - form - 16), true)
  }, [latestId])

  // In a chat the starters sit above the turns and load or grow on their own schedule (Your conversations after every
  // answer, the suggestions as Ask opens): while the reader is looking at the conversation, its turns keep their place on
  // screen, so an answer placed whole above the docked box stays there (D168). A smooth scroll still placing one has its end
  // moved with them. The browser's own scroll anchoring is off in these views (AskWidget): it would anchor on a suggestion
  // above the change, and on nothing at the top or in Safari. Closing and opening the window are neither a load nor a
  // growth: the opening places the conversation itself (D165), so only a change after a placement moves the turns, never
  // one the placement already measured (loopy-1).
  // The reader's own edit of Your conversations is not a load (D171): a confirmation opens in place of its row and closes
  // there, its message shows in it, and a deletion takes the row, all where the reader is working, so the turns under the
  // edit move instead. The deletion's handlers mark it (editList, below), and the observer lets its change of height go by
  // once.
  const listEdit = useRef(false)
  // Passive, as the padding's: the scroll box's ref is set only after this chat's layout effects on the first opening.
  useEffect(() => {
    const starters = startersRef.current
    const box = scroller.current
    if (!chat || !starters || !box) return
    startersAt.current = box.getClientRects().length ? starters.offsetHeight : null
    const settled = () => {
      smoothTo.current = null
    }
    box.addEventListener('scrollend', settled)
    const resized = new ResizeObserver(() => {
      // The closed window lays nothing out; the opening's placement sets the mark again.
      if (!box.getClientRects().length) {
        startersAt.current = null
        return
      }
      const now = starters.offsetHeight
      const change = startersAt.current === null ? 0 : now - startersAt.current
      startersAt.current = now
      if (!change) return
      if (listEdit.current) {
        listEdit.current = false
        return
      }
      // A smooth scroll still placing a turn has its end moved with them, wherever it has got to: it was measured before the
      // change, and a tall agenda (C1) can keep the turn below the box's bottom for most of the way.
      if (smoothTo.current !== null) {
        smoothTo.current += change
        box.scrollTo({ top: smoothTo.current, behavior: 'smooth' })
        return
      }
      const first = listRef.current?.querySelector('article')
      // Only while the conversation showed: its first turn's top was above the box's bottom before the change.
      if (!first || first.getBoundingClientRect().top - change >= box.getBoundingClientRect().bottom) return
      box.scrollTop += change
    })
    resized.observe(starters)
    return () => {
      resized.disconnect()
      box.removeEventListener('scrollend', settled)
    }
  }, [chat, scroller])
  // A change of view between two chats (the small window and a phone's full screen) lays the starters out afresh, and the
  // widget puts the reader's place back itself (AskWidget's anchor), measuring that layout: the mark is set from it in the
  // same commit, ahead of the widget, so the observer counts only what changes after it (loopy-1, client-a-4).
  useLayoutEffect(() => {
    const box = scroller.current
    const starters = startersRef.current
    if (chat && box && starters) startersAt.current = box.getClientRects().length ? starters.offsetHeight : null
  }, [view])

  /** A local turn answered on screen with no model call and nothing stored (N3 a, G1, G3). */
  const say = (text: string, reply: (typeof logTurns)[number]['reply']) => {
    const key = -++logKeys.current
    setLogTurns((l) => [...l, { key, after: thread[thread.length - 1]?.id ?? 0, text, reply }])
    setError(null)
    setPaused(null)
    setLatestId(key)
    onAnswer()
  }

  /** `pick`: a clarifying question's choice (A4), sent by its id; the server asks its own question naming it, never `text`. */
  const ask = async (text: string, { pick, page, toModel }: Sent = {}) => {
    const question = text.trim()
    // While the open conversation's deletion is on its way (D171) a question waits: the empty conversation that follows
    // would leave its answer nowhere.
    if (busy || (deleting && confirming === current.current) || question.length < QUESTION_MIN) return
    setShortChecked(false)
    setLogging(false)
    // N3 (a): these few whole sentences are answered on screen from the server's own table: no model call, nothing stored.
    // Any other wording, or the table not loaded, goes to Ask as before (D173).
    if (!pick && isCapabilityQuestion(question) && capabilities.data) {
      say(question, { kind: 'said', text: capabilityText(capabilities.data.actions) })
      setDraft((d) => (d === question ? '' : d))
      return
    }
    // P6: "Get ready for Team C’s review" sets the scene from the rules alone; the server checks the team's scope.
    const scene = pick ? null : sceneTeam(question)
    if (scene) {
      say(question, { kind: 'scene', teamId: scene })
      setDraft((d) => (d === question ? '' : d))
      return
    }
    // P4: "open Team C" gets links from fixed rules: no model call, nothing stored, and it works while Ask is paused. An
    // entry is offered only from the role's own list, read only for a request that names one.
    const entry = pick || toModel ? null : entryAsked(question)
    // Read before the list loads, and busy while it does: a second Ask waits, and a conversation opened meanwhile keeps
    // this question out of it (client-1).
    const sent = switches.current
    if (entry) setBusy(true)
    const entries = entry ? await api<InterventionsDto>('/interventions').then((r) => r.interventions.map((x) => x.id), () => []) : []
    if (entry) setBusy(false)
    if (switches.current !== sent) return
    const go = pick || toModel ? null : recognize(question, user.role, meta.teams, entries)
    if (go) {
      say(question, { kind: 'go', links: go })
      setDraft((d) => (d === question ? '' : d))
      return
    }
    setDraft(question)
    setBusy(true)
    setError(null)
    setPaused(null)
    setAskedHere(true)
    // The conversation this browser remembered as the question went, so an answer that arrives once the widget has gone
    // replaces only that, never a conversation opened since.
    const remembered = readConversation(key)
    try {
      // P2: the page in view, its path only (never its search, which may hold typed text); the server reads a record id from it.
      const answer = await apiStream('/ask', { question, ...(conversationId ? { conversationId } : {}), ...(page === false ? {} : { at: pathname }), ...(pick ? { pick } : {}) }, (event: AskProgress) => {
        // As for the answer below: a late line never lands in another conversation.
        if (switches.current !== sent || closed.current) return
        setPending((p) => (event.type === 'step' ? { step: event.label, card: p?.card ?? null } : { step: p?.step ?? ASK_STEPS.check, card: cardAnswer(event) }))
      })
      // Only the question sent leaves the box: a question a link typed in meanwhile (Start here) stays.
      setDraft((d) => (d === question ? '' : d))
      // The list gains the new conversation, or this one moves to the top with one more question.
      conversations.reload()
      // A review notice opened another conversation meanwhile: the answer stays in its own conversation, in the list.
      if (switches.current !== sent) return
      // The widget has gone meanwhile: Ask reopens this conversation next time.
      if (closed.current) {
        if (readConversation(key) === remembered) saveConversation(key, answer.conversationId)
        return
      }
      setTurns((t) => [...t.filter((x) => x.id !== answer.id), answer])
      current.current = answer.conversationId
      setConversationId(answer.conversationId)
      saveConversation(key, answer.conversationId)
      setLatestId(answer.id)
      onAnswer()
    } catch (e) {
      if (switches.current !== sent) return
      if (e instanceof ApiError && (e.body.code === 'AI_UNAVAILABLE' || e.body.code === 'DAY_LIMIT')) setPausedFor(question)
      if (e instanceof ApiError && e.body.code === 'AI_UNAVAILABLE') setPaused(e.message)
      // This session's AI requests for the day, or the account's day ceiling, are used up: Ask pauses until the day is over,
      // never predicting when (N2, Q11b).
      else if (e instanceof ApiError && e.body.code === 'DAY_LIMIT') setPaused(ASK_PAUSED.day)
      else setError(e instanceof ApiError ? e.message : 'The server could not be reached. Check your connection and try again.')
    } finally {
      setBusy(false)
      setPending(null)
    }
  }

  /**
   * B1: a description goes to the no-store AI fill (POST /api/ask/log-request), never to Ask, and its reply becomes a
   * local turn. A refusal keeps the box logging, so the description can be put another way. `starter`: a rules starter or
   * follow-up, which goes to the rules' reader even beside the Log form, never to the form's AI fill.
   */
  const describe = async (text: string, starter = false) => {
    const sentence = text.trim()
    if (busy || sentence.length < DESCRIBE_MIN) return
    setShortChecked(false)
    setDraft(sentence)
    setBusy(true)
    setError(null)
    setPaused(null)
    const sent = switches.current
    const after = thread[thread.length - 1]?.id ?? 0
    // B3: docked beside the Log form a card filled, a sentence changes that form, with its current values only; the
    // box keeps logging for the next one, and the page's own Save writes.
    if (refining && !starter) {
      const said = await refining(sentence)
      setBusy(false)
      if (switches.current !== sent || closed.current) return
      setDraft((d) => (d === sentence ? '' : d))
      say(sentence, { kind: 'said', text: said })
      return
    }
    const reply = await requestLog({ text: sentence })
    setBusy(false)
    if (switches.current !== sent || closed.current) return
    setDraft((d) => (d === sentence ? '' : d))
    const key = -++logKeys.current
    setLogTurns((l) => [...l, { key, after, text: sentence, reply, starter }])
    if (reply.kind !== 'refused') setLogging(false)
    setLatestId(key)
    onAnswer()
  }
  // B3: once a card fills the Log form beside the window (docked, F17), the box takes sentences that change that form.
  const refineLog = usePageHandlers().refineLog
  const refining = useAskWidget()?.dock ? refineLog : undefined
  // J1: a description, not a change to the docked form (a computer's), may be dictated on a phone. Only a phone has the
  // hint at all, so a computer's screen reader never hears it through the box's description.
  const dictating = logging && !refining && phone
  useEffect(() => {
    if (refining) setLogging(true)
  }, [!!refining])
  /** The "Log an intervention" starter: the box takes descriptions, and focus. Back to questions undoes it. */
  const startLogging = () => {
    setLogging(true)
    setShortChecked(false)
    boxRef.current?.focus({ preventScroll: true })
  }
  /** X7: a logging request asked as a question goes to logging mode with its words in the box, for the asker to send. */
  const logWith = (text: string) => {
    if (busy) return
    startLogging()
    if (text) setDraft(text.slice(0, DESCRIPTION_MAX))
  }
  // Once the box has grown by its logging line, the newest turn shows above it (S5b-17). With no turn yet the conversation
  // stays at its end while the window changes size (a change of view), never as the reader scrolls.
  const noTurns = !thread.length && !logTurns.length && !pending
  useLayoutEffect(() => {
    const box = scroller.current
    if (!logging || !box) return
    showNewest()
    if (!noTurns) return
    const resized = new ResizeObserver(() => scrollBoxTo(box, box.scrollHeight, false))
    resized.observe(box)
    return () => resized.disconnect()
  }, [logging, noTurns])
  const stopLogging = () => {
    setLogging(false)
    setShortChecked(false)
    // The button goes with the mode, so focus goes to the box it was about.
    boxRef.current?.focus({ preventScroll: true })
  }

  // The latest ask(), for A1's Ask again, reached through the check-in rows' context so an answer's memo holds (UX-16).
  const askRef = useRef(ask)
  askRef.current = ask
  const askAgain = useRef((question: string, sent?: Sent) => void askRef.current(question, sent)).current

  /** Opens a conversation from a link, a notice or Your conversations; its stored turns load from the server. */
  const openConversation = (id: string) => {
    saveConversation(key, id)
    if (id === current.current) return
    switches.current += 1
    scrollFor.current = id
    setSuperseded(history.data)
    current.current = id
    setTurns([])
    setLogTurns([])
    setConversationId(id)
    setOpened(id)
    setLatestId(null)
    setError(null)
    setPaused(null)
    setPending(null)
  }

  /** An empty conversation in place of the open one, whose next question starts a new one: New conversation's, and a
   *  deleted open conversation's (D171). */
  const clearConversation = () => {
    switches.current += 1
    scrollFor.current = null
    current.current = null
    setTurns([])
    setLogTurns([])
    setConversationId(null)
    setOpened(null)
    setLatestId(null)
    setError(null)
    setPaused(null)
    setPending(null)
    saveConversation(key, null)
    setDraft('')
    setShortChecked(false)
  }

  /**
   * New conversation: an empty conversation. Nothing is lost, since the server keeps every conversation; the toast says
   * so, pointing to "Your conversations" only when that lists the earlier one (a conversation whose turns this role cannot
   * see is not listed, UX-22), and the question box takes focus.
   */
  const startEmpty = () => {
    const earlier = current.current
    const listed = !!earlier && !!conversations.data?.conversations.some((c) => c.id === earlier)
    clearConversation()
    toast(listed ? 'New conversation started. Reopen the earlier one from Your conversations.' : 'New conversation started.')
    boxRef.current?.focus()
  }
  // Another conversation, or a new one, drops a flag's unsaved reason, so the widget asks first, as leaving the Ask page
  // did (UX-03); the question box itself is never unsaved input (D75).
  const startOver = () => {
    if (busy || !confirmWidgetDiscard()) return
    startEmpty()
  }

  // Deleting a conversation from Your conversations (D171): one confirmation at a time, in place of its row. Its state
  // lives here, shared by both copies of the list, so a change of view keeps it.
  const [confirming, setConfirming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  // Deleted here: such a row leaves the list at once, before the list has reloaded.
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(() => new Set())
  /** The copy of Your conversations that shows: each layout keeps one mounted, and the other is not displayed. */
  const shownList = () => [...(scroller.current?.querySelectorAll<HTMLElement>(LIST) ?? [])].find((list) => list.getClientRects().length > 0)
  /** The confirmation's Delete, in the copy that shows. */
  const confirmButton = () => shownList()?.querySelector<HTMLElement>('[role="group"] button')
  /**
   * Moves focus once the list has drawn. Only focus on the page, on the window itself or still in the list moves: Safari
   * (every browser on an iPhone or iPad) and Firefox on a Mac never focus a pressed button, so the press focuses the
   * nearest box that takes focus, the window, which a touch screen also focuses as the widget opens. Focus the reader has
   * put on another control while a deletion was on its way stays there, as it does when the widget has closed meanwhile.
   */
  const focusFromList = (find: () => HTMLElement | null | undefined) =>
    focusAfterRender(() => {
      const active = document.activeElement
      const neutral = !active || active === document.body || active === scroller.current?.closest('[role="dialog"]')
      return neutral || active.closest(LIST) ? find() : null
    })
  // What needs you (C1), one state for both layouts: closed as Loopy opens, its summary line saying what it holds (X15);
  // opening or closing it is the reader's own edit too (below).
  const [agendaOpen, setAgendaOpen] = useState(false)
  /** Marks the next change of the starters' height as the reader's own edit of the list (listEdit), in the chat views. */
  const editList = () => {
    if (chat) listEdit.current = true
  }
  // A mark that met no change of height goes two frames after its edit is drawn, so it never swallows a later load's: the
  // observer reports after a frame's animation callbacks, so one frame is too soon. Counted from the drawing, since a
  // deletion's outcome is drawn a task after its response.
  useLayoutEffect(() => {
    if (!listEdit.current) return
    let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => (listEdit.current = false))))
    return () => cancelAnimationFrame(frame)
  }, [confirming, deleted, deleteError, agendaOpen])
  /** A row's delete button: the row turns into the confirmation, with focus on Delete. */
  const askDelete = (id: string) => {
    if (busy || deleting) return
    editList()
    setConfirming(id)
    setDeleteError(null)
    focusFromList(confirmButton)
  }
  /** Cancel, or Escape in the confirmation: the row comes back, with focus on its delete button. */
  const cancelDelete = () => {
    const id = confirming
    if (!id || deleting) return
    editList()
    setConfirming(null)
    setDeleteError(null)
    focusFromList(() => shownList()?.querySelector(`a[href="/ask?c=${id}"]`)?.closest('li')?.querySelector<HTMLElement>('button'))
  }
  /**
   * Delete: the row leaves the list, which reloads, and focus goes to the conversation now in its place (the next one,
   * else the one before), or to the question box once none is left. The open conversation gives way to an empty one, as
   * New conversation's does, with this toast instead of its own. A failure keeps the confirmation open and says why.
   */
  const confirmDelete = async () => {
    const id = confirming
    if (!id || deleting || busy) return
    const listed = (conversations.data?.conversations ?? []).filter((c) => !deleted.has(c.id))
    const at = listed.findIndex((c) => c.id === id)
    const next = at < 0 ? undefined : (listed[at + 1] ?? listed[at - 1])?.id
    // The last try's message leaves the confirmation as this one starts.
    if (deleteError) editList()
    setDeleting(true)
    setDeleteError(null)
    try {
      await api<DeletedConversationDto>(`/ask/conversations/${id}`, { method: 'DELETE' })
    } catch (e) {
      // Nothing of it is left to delete (another tab or viewer of the shared account deleted it first): it goes as a
      // deletion does, so the row never stays behind with an error the reader cannot act on.
      if (!(e instanceof ApiError && e.status === 404)) {
        editList()
        setDeleteError(e instanceof ApiError ? e.message : 'The server could not be reached. Check your connection and try again.')
        setDeleting(false)
        focusFromList(confirmButton)
        return
      }
    }
    editList()
    setDeleted((d) => new Set(d).add(id))
    conversations.reload()
    setConfirming(null)
    setDeleting(false)
    // Ask never reopens it, even when another conversation is open here now.
    if (readConversation(key) === id) saveConversation(key, null)
    const wasOpen = current.current === id
    if (wasOpen) clearConversation()
    toast('Conversation deleted.')
    focusFromList(() => (!wasOpen && next ? shownList()?.querySelector<HTMLElement>(`a[href="/ask?c=${next}"]`) : null) ?? boxRef.current)
  }
  const deletion: Deletion = { confirming, deleting, error: deleteError, deleted, ask: askDelete, cancel: cancelDelete, confirm: () => void confirmDelete() }

  // The conversation a link or address opened with is the one open here now, so Ask reopens it next time, after a reload
  // too, as the Ask page's address used to (UX-07). Once, as the conversation mounts with it.
  useEffect(() => {
    if (initialId && initialId === request?.conversation) saveConversation(key, initialId)
  }, [])

  // A link or address asked for a conversation, a question or a briefing: open it (asking first about a typed flag reason),
  // type the question in, or show the briefing.
  const handled = useRef(request?.id ?? 0)
  useEffect(() => {
    if (!request || request.id === handled.current) return
    handled.current = request.id
    if (request.briefing) {
      revealBriefing.current = true
      if (request.briefing === briefing) briefingState.reload()
      else setBriefing(request.briefing)
    }
    if (request.conversation && request.conversation !== current.current) {
      if (!confirmWidgetDiscard()) return
      openConversation(request.conversation)
    }
    if (request.logging && user.screens.includes('log') && !actionsPaused) setLogging(true)
    if (request.draft !== null) {
      setDraft(request.draft.slice(0, request.logging ? DESCRIPTION_MAX : QUESTION_MAX))
      setShortChecked(false)
    }
  }, [request])

  // The briefing a notice opened comes into view as it arrives, from its start (C2).
  useEffect(() => {
    if (!revealBriefing.current || briefingState.data?.quarterId !== briefing) return
    revealBriefing.current = false
    reveal(briefingRef.current, 'start', false)
  }, [briefingState.data])
  // A quarter no longer loaded (a reset since its notice) has no briefing to retry: the section leaves, as its notice did.
  useEffect(() => {
    if (briefingState.error?.status === 400) setBriefing(null)
  }, [briefingState.error])

  // Each opening of the widget is a visit, as each visit to the Ask page was: what the server holds now (reviewer
  // outcomes, new suggestions, the pause) loads again, and the last question's outcome is cleared.
  const seenVisit = useRef(visit)
  useEffect(() => {
    if (visit === seenVisit.current) return
    seenVisit.current = visit
    setAt(pathname)
    suggestions.reload()
    agenda.reload()
    conversations.reload()
    capabilities.reload()
    if (briefing) briefingState.reload()
    const id = current.current
    if (id && opened !== id) {
      // A conversation started here has no stored turns loaded yet: load them, as reopening it would.
      setSuperseded(history.data)
      setOpened(id)
    } else if (opened) history.reload()
    setAskedHere(false)
    setError(null)
    setPaused(null)
    setShortChecked(false)
    setLatestId(null)
    // A confirmation left open goes too, as it went with the page (D171), unless its request is on its way.
    if (!deleting) {
      setConfirming(null)
      setDeleteError(null)
    }
  }, [visit])

  // A page change while Loopy shows brings that page's suggestions, but never under a pointer or focus on the list, where a
  // question would change under a finger about to tap it (D182); those wait for the next opening. Closed, the next opening
  // reads them.
  useEffect(() => {
    const box = scroller.current
    if (!box?.getClientRects().length || box.querySelector('section[aria-label="Suggested questions"]:is(:hover, :focus-within)')) return
    setAt(pathname)
  }, [pathname])

  // Ask is disabled only while the box is empty; a question of one or two characters is explained under the box, which
  // keeps focus (UX-06).
  const askDraft = () => {
    const length = draft.trim().length
    if (busy || !length) return
    if (length < shortest) {
      setShortChecked(true)
      focusAfterRender(() => boxRef.current)
      return
    }
    void (logging ? describe(draft) : ask(draft))
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    askDraft()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      askDraft()
    }
  }

  // The suggested questions and earlier conversations have a place in each layout, both always mounted: a change of view
  // only hides one, so focus on a suggestion hands over to its twin (AskWidget) and nothing is drawn afresh, and the
  // list's Show more is the same in both.
  const [showAllConversations, setShowAllConversations] = useState(false)
  const [showAllAttention, setShowAllAttention] = useState(false)
  const [showAllCloses, setShowAllCloses] = useState(false)
  // N3 (a)'s starters for a manager; for an HR business partner the decision view (G1) and, while any wait, the "Other"
  // entries to categorize (G3): each read by rules, so none waits on the AI.
  // P6: on a team's page in scope, its review scene first (read with the suggestions' page, so the list never moves under a finger).
  const sceneTeamAt = meta.teams.find((t) => at.replace(/\/+$/, '') === `/teams/${t.id}`)
  const rulesStarters = [
    ...(sceneTeamAt ? [{ text: SCENE_TEXT.starter(sceneTeamAt.name), run: () => say(SCENE_TEXT.starter(sceneTeamAt.name), { kind: 'scene', teamId: sceneTeamAt.id }) }] : []),
    ...(capabilities.data?.starters ?? []).map((text) => ({ text, run: () => void describe(text, true) })),
    ...(user.role === 'hrbp' ? [{ text: PORTFOLIO_STARTER, run: () => say(PORTFOLIO_STARTER, { kind: 'portfolio' }) }] : []),
    ...(user.role === 'hrbp' && agenda.data?.attention.some((n) => n.kind === 'uncategorized') ? [{ text: CATEGORIZE_STARTER, run: () => say(CATEGORIZE_STARTER, { kind: 'categorize' }) }] : []),
    ...(mine.data && changedThroughLoopy(mine.data.actions).length ? [{ text: CHANGES_STARTER, run: () => say(CHANGES_STARTER, { kind: 'changes' }) }] : []),
  ]
  // C2's briefing: in a chat it opens the starters; in the expanded view it is the conversation column's, never the narrow
  // left column's, so its results and cards get the room an answer gets (X2).
  const briefingBlock = (asChat: boolean) =>
    briefing && (
      <Briefing
        quarter={briefing}
        state={briefingState}
        chat={asChat}
        shown={asChat === chat}
        showAll={showAllBriefing}
        onShowAll={setShowAllBriefing}
        summary={summaryTap}
        ref={asChat === chat ? briefingRef : undefined}
      />
    )
  const starters = (asChat: boolean) => (
    <>
      {asChat && briefingBlock(true)}
      {/* X15: what needs the reader first, then three ways to start, then the actions. */}
      <Agenda
        state={agenda}
        chat={asChat}
        shown={asChat === chat}
        open={agendaOpen}
        onOpen={(open) => {
          // The reader's own change, as an edit of Your conversations: the block grows under the button, which stays put.
          editList()
          setAgendaOpen(open)
        }}
        showAll={showAllAttention}
        onShowAll={setShowAllAttention}
        showAllCloses={showAllCloses}
        onShowAllCloses={setShowAllCloses}
      />
      <Suggestions state={suggestions} asked={asked} onAsk={ask} busy={busy} chat={asChat} off={suggestionsOff} />
      {user.screens.includes('log') && (
        <div className={asChat ? undefined : 'mt-8'}>
          {/* I5: no logging mode while reviewers pause Loopy's actions, as no card it made could be saved (X3). */}
          {!actionsPaused && (
            <Button variant="secondary" size="sm" className="max-sm:h-11" onClick={startLogging} disabled={busy}>
              <Plus className="h-4 w-4" aria-hidden /> Log an intervention
            </Button>
          )}
          {/* N3 (a): a manager's starters, in Home's order, which fixed rules read with no AI: a tap sends one to the rules'
              reader, never to Ask, so they stay at every pause and limit. An HR business partner's open rules-only cards (G1, G3). */}
          {rulesStarters.length > 0 && (
            <ul className={cx('divide-y divide-line', !actionsPaused && 'mt-2')}>
              {rulesStarters.map((s) => (
                <li key={s.text}>
                  <button type="button" onClick={s.run} disabled={busy} className={LIST_ROW}>
                    <span aria-hidden className="shrink-0 border-l-3 border-line" />
                    <span className="py-3">{s.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {/* N3 (c): after the suggestions, which stay where a first opening shows them (D168). */}
      {newInLoopy && (
        <p className={cx('max-w-xl text-pretty text-ink-soft', asChat ? 'text-xs leading-normal' : 'mt-8 text-sm leading-relaxed')}>
          <span className="font-semibold text-ink">New in Loopy.</span> What you describe for logging is never stored, and each change you confirm goes in the audit log, as a Save on a page does. I
          cannot see names or individual answers, and I never rank teams or evaluate managers.
        </p>
      )}
      <Conversations state={conversations} openId={conversationId} busy={busy} chat={asChat} showAll={showAllConversations} onShowAll={setShowAllConversations} deletion={deletion} />
    </>
  )
  // A1's live rows load once an answer shows a result card, or once the agenda lets a manager answer check-ins here (C1),
  // due ones or not, so the list stays live after the last one is recorded.
  const needRows =
    thread.some((t) => !t.retracted && (!!t.verdicts?.length || !!t.checkIns)) ||
    !!agenda.data?.answerInLoopy ||
    !!briefingState.data?.answerInLoopy ||
    logTurns.some((l) => (l.reply.kind === 'checkin' && l.reply.answerInLoopy) || l.reply.kind === 'checkins')
  // B1's local turns, each after the turn it followed; one whose turn is no longer shown goes at the end.
  const shownIds = new Set(thread.map((t) => t.id))
  const logsAfter = (after: number | 'end') =>
    logTurns
      .filter((l) => (after === 'end' ? l.after !== 0 && !shownIds.has(l.after) : l.after === after))
      .map((l) => (
        <article key={l.key} ref={l.key === latestId ? latestRef : undefined} className="space-y-4 @max-[40rem]/ask:space-y-3">
          <UserBubble text={l.text} />
          <AgentBubble>
            {l.reply.kind === 'said' ? (
              <p className="max-w-xl text-pretty text-base leading-relaxed text-ink @max-[40rem]/ask:text-sm @max-[40rem]/ask:leading-normal">{l.reply.text}</p>
            ) : l.reply.kind === 'portfolio' ? (
              <PortfolioBlock />
            ) : l.reply.kind === 'categorize' ? (
              <CategorizeBlock />
            ) : l.reply.kind === 'changes' ? (
              <ChangesBlock />
            ) : l.reply.kind === 'scene' ? (
              <SceneBlock teamId={l.reply.teamId} />
            ) : l.reply.kind === 'go' ? (
              <GoBlock links={l.reply.links} busy={busy} onAsk={() => void ask(l.text, { toModel: true })} />
            ) : (
              <LogReplyView reply={l.reply} rowsAt={l.key} starter={l.starter} />
            )}
          </AgentBubble>
        </article>
      ))
  // The expanded view reads title, conversation and question box, then suggested questions and earlier conversations, so
  // in a narrow view the box comes first and reading and Tab order follow the screen (R-06, R-13); on a wide one the grid
  // puts the title and, under it, the suggestions in the left column, staying in view while the conversation scrolls.
  // The chat views fill the window, so the box sits at its foot even before the first question (D168).
  return (
    <CheckInRowsProvider need={needRows} visit={visit} onAskAgain={askAgain}>
    <AskAgain value={askAgain}>
    <Newest value={newest?.id ?? null}>
    <Starters value={{ texts: capabilities.data?.starters ?? [], run: (text) => void describe(text, true), busy }}>
    <LogWith value={logWith}>
    <div
      className={cx(
        'mx-auto w-full max-w-page',
        chat
          ? cx('flex min-h-full flex-col', compact ? 'px-4 pt-5' : 'px-6 pt-6')
          : 'grid grid-cols-1 gap-10 px-6 pt-10 pb-10 @min-[64rem]/ask:grid-cols-[300px_minmax(0,1fr)] @min-[64rem]/ask:grid-rows-[auto_1fr] @min-[64rem]/ask:gap-y-8 @min-[80rem]/ask:px-0',
      )}
    >
      <div className={cx('min-w-0', chat ? (compact ? 'pb-5' : 'pb-6') : '@min-[64rem]/ask:col-start-1 @min-[64rem]/ask:row-start-1')}>
        {/* The widget's bar names the assistant ("Loopy", the dialog's name, D170), so the title starts here. */}
        <h1 className={cx('font-serif', chat ? 'text-lg leading-snug' : 'text-3xl leading-display @min-[40rem]/ask:text-4xl')}>Ask about your interventions</h1>
        {/* The widget's description too (aria-describedby), so a screen reader hears it, the request not to type names
            included, as focus enters Ask. */}
        <p id="ask-lede" className={chat ? 'mt-1 text-xs leading-normal text-ink-soft' : 'mt-3 max-w-2xl text-pretty text-lg font-light text-ink'}>
          Answers cover {user.role === 'manager' ? 'your teams' : 'the teams in your units'} and organization-wide playbook results. Please don&rsquo;t type names.
        </p>
        {/* In the wide expanded view the button sits above the suggestions instead, which stay in view while the conversation scrolls. */}
        {started && (
          <div className={chat ? 'mt-2' : 'mt-5 @min-[64rem]/ask:hidden'}>
            <NewConversation onClick={startOver} busy={busy} quiet={chat} />
          </div>
        )}
      </div>

      {/* The conversation in chat order, with the question box at the bottom. */}
      <section aria-label="Conversation" className={cx('min-w-0', chat ? 'flex flex-1 flex-col' : '@min-[64rem]/ask:col-start-2 @min-[64rem]/ask:row-span-2 @min-[64rem]/ask:row-start-1')}>
        <div ref={listRef} className={cx('flex flex-col pb-6', chat ? 'gap-6' : 'gap-8')}>
          {/* The assistant introduces itself by name (D170) in one short line; what it can do is one tap away (X15). One
              element in both layouts, so its open state survives Expand and Collapse. */}
          <AgentBubble>
            <p className="max-w-xl text-balance text-base leading-relaxed text-ink @max-[40rem]/ask:text-sm @max-[40rem]/ask:leading-normal">
              Hello {user.name.split(' ')[0]}, I&rsquo;m Loopy. Fixed, tested rules produce every number and verdict; I explain them.
              {/* I5: a state, not a capability, so it stays in view. */}
              {capabilities.data?.paused && ' Reviewers have paused my actions for now, so I cannot prepare changes. Every page still works.'}
            </p>
            <details className="group/can mt-1">
              <summary className={cx(TEXT_ACTION, 'inline-flex min-h-8 cursor-pointer list-none items-center gap-1 max-sm:min-h-11 [&::-webkit-details-marker]:hidden')}>
                What I can do
                <ChevronDown className="h-4 w-4 shrink-0 group-open/can:rotate-180" aria-hidden />
              </summary>
              <p className="mt-1 max-w-xl text-pretty text-sm leading-normal text-ink-soft">
                I can tell you whether a meaningful improvement followed an intervention, how complete it was,{' '}
                {user.screens.includes('summary') ? 'what has worked for similar teams, and summarize results for leaders' : 'and what has worked for similar teams'}.
                {/* N3 (a): the changes Loopy can prepare, only those the role's own screens allow, which the server enforces too;
                    I5: none while reviewers pause them. */}
                {!capabilities.data?.paused && actions.length > 0 && ` For ${user.role === 'manager' ? 'your teams' : 'the teams in your units'} I can also ${joinWords(actions)}. Nothing changes until you confirm.`}
              </p>
            </details>
          </AgentBubble>
          {/* Mounted in every view and hidden in a chat, as the starters are, so a change of view keeps what was opened in it. */}
          {briefing && (
            <div className={chat ? 'hidden' : undefined}>
              <AgentBubble>{briefingBlock(false)}</AgentBubble>
            </div>
          )}
          {/* In a chat, the starters follow the greeting, ahead of the conversation's turns. */}
          <div ref={startersRef} className={chat ? 'space-y-6' : 'hidden'}>
            {starters(true)}
          </div>
          {loadingHistory && <LoadingState label="Loading the conversation" />}
          {!!opened && history.error && <ErrorState error={history.error} onRetry={history.reload} />}
          {!!loaded?.hidden && (
            <p className="flex items-start gap-2 bg-surface px-3 py-2 text-sm leading-snug text-ink-soft">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
              Answers your current role cannot see are not shown here.
            </p>
          )}
          {logsAfter(0)}
          {thread.map((t) => (
            <Fragment key={t.id}>
              <article ref={t.id === latestId ? latestRef : undefined} className="space-y-4 @max-[40rem]/ask:space-y-3">
                <UserBubble text={t.question} />
                <AgentBubble>{t.retracted ? <RetractedNotice onAskAgain={() => void ask(t.question)} busy={busy} /> : <AnswerView answer={t} />}</AgentBubble>
              </article>
              {logsAfter(t.id)}
            </Fragment>
          ))}
          {logsAfter('end')}
          {/* An article, as the turns are: showNewest and the widget's scroll anchor find the newest one by that tag. */}
          {pending && (
            <article className="space-y-4 @max-[40rem]/ask:space-y-3">
              <AgentBubble>
                <div className="space-y-4">
                  <p className="text-sm leading-snug text-muted">{pending.step}</p>
                  {pending.card && (
                    <WithoutCheckInRows>
                      <AnswerContent answer={pending.card} />
                    </WithoutCheckInRows>
                  )}
                </div>
              </AgentBubble>
            </article>
          )}
          {pauseMessage && <PausedPanel message={pauseMessage} overdue={agenda.data?.due.filter((r) => r.overdue).length} question={paused ? pausedFor : ''} />}
          {error && <AskError message={error} />}
        </div>
        {/* X17: a phone's full screen ends with one 12 px note, at the foot while the conversation is short. */}
        {phone && <FooterNote className="mt-auto pt-8 pb-4" />}

        {/* In every view the box stays at the bottom while a long conversation scrolls above it, as in any chat; it still
            follows the conversation in the reading and Tab order. In the expanded view its rule spans the conversation
            column and its box is indented by the marker gutter (w-12 plus gap-3), lining up with the answers above it, so an
            answer scrolling under it never reads as a closed box; in a chat it spans the window, at its foot from the first moment.
            Printed, it follows the conversation. */}
        <form
          ref={formRef}
          onSubmit={submit}
          className={cx('sticky bottom-0 z-10 border-t border-line bg-canvas print:static', chat ? cx('py-3', compact ? 'mt-auto -mx-4 px-4' : '-mx-6 px-6') : 'py-4 @min-[40rem]/ask:pl-15')}
        >
          {/* B1's logging mode says itself, before anything is sent, and the way back. */}
          {logging && (
            <div className="mb-2 flex items-start justify-between gap-3">
              <p id="ask-logging" className="max-w-md text-pretty text-xs leading-snug text-ink-soft">
                <span className="font-semibold text-ink">Logging an intervention.</span> Say the team, what it is and when it starts. Your description fills the fields once and is not stored.
              </p>
              <Button variant="ghost" size="sm" className="-mr-3 -mt-1.5 shrink-0 max-sm:h-11" onClick={stopLogging}>
                Back to questions
              </Button>
            </div>
          )}
          <label htmlFor="ask-question" className="sr-only">
            {logging ? 'Your description' : 'Your question'}
          </label>
          {/* Gallup's field, with the focus ring drawn around the whole field instead of the bare textarea; its rule is red
              while the question is too short. */}
          {/* On a phone the 44 px Ask button meets the field's right edge and its rule. */}
          <div className={cx(compact ? 'gap-2 px-3' : 'gap-3 px-4', phone && 'pr-0', 'flex items-end rounded-t-sm border-0 border-b-2 border-line-strong bg-surface transition-colors focus-within:border-focus has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-focus has-[textarea[aria-invalid=true]]:border-danger')}>
            <textarea
              id="ask-question"
              ref={boxRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              readOnly={busy}
              rows={1}
              maxLength={logging ? DESCRIPTION_MAX : QUESTION_MAX}
              enterKeyHint="send"
              placeholder={logging ? (refining ? 'What to change in the Log form' : 'The team, the intervention and its start') : awaitingClarification ? 'Answer the question above' : 'Ask about an intervention, a team, or the playbook'}
              aria-invalid={tooShort || undefined}
              aria-describedby={cx(tooShort && SHORT_ID, logging && 'ask-logging', 'ask-hint', dictating && 'ask-dictate')}
              className={cx(
                'field-sizing-content min-w-0 flex-1 resize-none bg-transparent text-ink outline-none placeholder:text-muted',
                // Chat text in the small window, which only computers open; the full screen keeps 16 px, so iOS does not
                // zoom, and the expanded view the Ask page's field.
                compact ? 'max-h-32 min-h-10 py-2.5 text-sm leading-5' : phone ? 'max-h-40 min-h-11 py-2.5 text-base leading-6' : 'max-h-48 min-h-12 py-3 text-base leading-6',
              )}
            />
            <button
              type="submit"
              disabled={busy || !draft.trim()}
              className={cx(
                'relative flex shrink-0 items-center gap-1.5 rounded-sm border px-3 font-medium uppercase tracking-kicker transition-colors',
                compact ? 'mb-1 h-8 text-2xs' : phone ? 'h-11 text-xs' : chat ? 'mb-1 h-9 text-xs' : 'mb-1.5 h-9 text-xs',
                buttonColors('primary'),
                busy ? 'cursor-wait' : 'disabled:cursor-not-allowed disabled:border-disabled-fill disabled:bg-disabled-fill disabled:text-on-disabled',
              )}
            >
              {/* While Loopy answers, the spinner alone shows (D174), over the word it hides, so the button keeps its width;
                  its name says what is happening. */}
              <span className={busy ? 'invisible' : undefined}>{logging ? 'Send' : 'Ask'}</span>
              {busy && (
                <>
                  <Loader2 className={cx('absolute inset-0 m-auto animate-spin', compact ? 'h-3.5 w-3.5' : 'h-4 w-4')} aria-hidden />
                  <span className="sr-only">Loopy is answering</span>
                </>
              )}
            </button>
          </div>
          <FieldError prefix="ask" field="question" message={!tooShort ? null : logging ? 'Describe the intervention in a sentence or two.' : `Ask a question of at least ${QUESTION_MIN} characters.`} alert />
          <div className={cx('flex items-baseline gap-3 text-xs text-muted', chat ? 'mt-1.5' : 'mt-2')}>
            {/* A keyboard's instruction, so it follows the device (a computer), not the widget's width. */}
            <p id="ask-hint" className="hidden sm:block">
              Enter to {logging ? 'send' : 'ask'} · Shift+Enter for a new line
            </p>
            {/* FR-26: the window says its data is synthetic wherever it is, with the demo bar shown or hidden (X15); it is the
                window's one label, so the covering views' strip carries Help only. */}
            <span className="ml-auto shrink-0">Synthetic data</span>
          </div>
          {/* J1: on a phone, the keyboard's own microphone types a description; ImpactLoop gets only the text that is sent. */}
          {dictating && (
            <p id="ask-dictate" className={cx('text-xs text-muted', chat ? 'mt-1.5' : 'mt-2')}>
              Your keyboard&rsquo;s microphone can type this for you. Check the words and leave out names before you send.
            </p>
          )}
        </form>
        <p className="sr-only" aria-live="polite">
          {busy ? (pending?.step ?? 'Loopy is answering.') : latestId !== null ? 'Answer ready above the question box.' : ''}
        </p>
      </section>

      {/* The first block follows the lede at the grid's own gap, not its step after another block. */}
      <div className={cx('min-w-0 @min-[64rem]/ask:sticky @min-[64rem]/ask:top-6 @min-[64rem]/ask:col-start-1 @min-[64rem]/ask:row-start-2 @min-[64rem]/ask:self-start [&>section:first-of-type]:mt-0', chat && 'hidden')}>
        {started && (
          <div className="mb-8 hidden @min-[64rem]/ask:block">
            <NewConversation onClick={startOver} busy={busy} />
          </div>
        )}
        {starters(false)}
      </div>
    </div>
    </LogWith>
    </Starters>
    </Newest>
    </AskAgain>
    </CheckInRowsProvider>
  )
}

// ---------------------------------------------------------------- page-level states

/** New conversation: a secondary button, or in a chat a quiet text button, lined up with the title above it. */
function NewConversation({ onClick, busy, quiet = false }: { onClick: () => void; busy: boolean; quiet?: boolean }) {
  return (
    <Button variant={quiet ? 'ghost' : 'secondary'} size="sm" onClick={onClick} disabled={busy} className={cx('max-sm:h-11', quiet && '-ml-3')}>
      <Plus className="h-4 w-4" aria-hidden /> New conversation
    </Button>
  )
}

/** An HR business partner's rules-only starters (G1, G3), shown as the asker's words on the turn they open. */
const PORTFOLIO_STARTER = 'Results by next step: expand or discontinue'
const CATEGORIZE_STARTER = 'Categorize the waiting “Other” entries'
/** I4: every asker's, once Loopy changed something in this session. */
const CHANGES_STARTER = 'What I changed through Loopy'

/** A row of Loopy's lists of things to tap: Suggested questions, and the rules' starters (N3 a, G1, G3). */
const LIST_ROW = 'flex w-full gap-3 pr-3 max-sm:min-h-11 text-left text-sm leading-snug text-ink transition-colors not-disabled:hover:bg-surface not-disabled:active:bg-surface disabled:cursor-not-allowed disabled:text-on-disabled'

// X15: at most three, in the server's order, so the first shows as Loopy opens.
const SUGGESTION_LIMIT = 3

function Suggestions({
  state,
  asked,
  onAsk,
  busy,
  chat,
  off,
}: {
  state: ReturnType<typeof useApi<{ suggestions: string[] }>>
  asked: Set<string>
  onAsk: (q: string) => void
  busy: boolean
  chat: boolean
  /** At the month's or the day's limit a suggestion would surely fail, so none is offered (N2). */
  off: boolean
}) {
  return (
    <section aria-label="Suggested questions" className={chat ? undefined : 'mt-8'}>
      <h2 className={chat ? 'mb-2 font-sans text-xs font-semibold text-muted' : 'mb-3 font-serif text-xl font-semibold leading-tight text-ink'}>Suggested questions</h2>
      {off ? (
        <p className="flex items-start gap-2 bg-surface px-3 py-2 text-sm leading-snug text-ink-soft">
          <PauseCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
          Suggested questions are unavailable until Ask resumes.
        </p>
      ) : state.error ? (
        <ErrorState error={state.error} onRetry={state.reload} />
      ) : state.loading && !state.data ? (
        <LoadingState label="Loading suggestions" className="py-3" />
      ) : !state.data?.suggestions.length ? (
        <EmptyState title="No suggestions yet" text="Suggestions come from your teams’ logged interventions. Type your own question in the question box, or log an intervention first." />
      ) : (
        <ol className="divide-y divide-line">
          {state.data.suggestions.slice(0, SUGGESTION_LIMIT).map((q) => {
            // Questions already asked in this conversation stay marked, as in a chat history.
            const done = asked.has(q)
            return (
              <li key={q}>
                <button type="button" onClick={() => onAsk(q)} disabled={busy} className={LIST_ROW}>
                  {/* Gallup's list rule instead of number badges: teal once asked in this conversation. */}
                  <span aria-hidden className={cx('shrink-0 border-l-3', done ? 'border-brand' : 'border-line')} />
                  <span className="py-3">{q}</span>
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

/** Deleting a conversation from Your conversations (D171), as each copy of the list shows it. */
interface Deletion {
  /** The conversation whose confirmation is open in place of its row: one at a time. */
  confirming: string | null
  /** Its request is on its way. */
  deleting: boolean
  /** Why the last request failed. */
  error: string | null
  /** Deleted here: these leave the list before it has reloaded. */
  deleted: ReadonlySet<string>
  ask(id: string): void
  cancel(): void
  confirm(): void
}

/**
 * Earlier conversations, newest first, to reopen an answer later; the server lists only what the active role may see.
 * Each is a link to its address (/ask?c=), which the widget opens in place (D165); it opens in a new tab or another
 * browser too. After each link, a button deletes it once a confirmation in place of its row says so (D171). While a
 * question is being answered they wait, dimmed, as the buttons they replace did.
 */
function Conversations({
  state,
  openId,
  busy,
  chat,
  showAll,
  onShowAll,
  deletion,
}: {
  state: ReturnType<typeof useApi<ConversationsDto>>
  openId: string | null
  busy: boolean
  chat: boolean
  showAll: boolean
  onShowAll: (showAll: boolean) => void
  deletion: Deletion
}) {
  const all = (state.data?.conversations ?? []).filter((c) => !deletion.deleted.has(c.id))
  // Until there is one to reopen (or while the first list loads), the section stays out of the way.
  if (!state.error && !all.length) return null
  const shown = showAll ? all : all.slice(0, CONVERSATION_LIMIT)
  return (
    <section aria-label="Your conversations" className={chat ? undefined : 'mt-8'}>
      <h2 className={chat ? 'mb-2 font-sans text-xs font-semibold text-muted' : 'mb-3 font-serif text-xl font-semibold leading-tight text-ink'}>Your conversations</h2>
      {state.error ? (
        <ErrorState error={state.error} onRetry={state.reload} />
      ) : (
        <>
          <ul className="divide-y divide-line">
            {shown.map((c) => {
              const current = c.id === openId
              return (
                // The link, then its delete button beside it, never inside it.
                <li key={c.id} className="flex items-center gap-1">
                  {deletion.confirming === c.id ? (
                    <DeleteConfirmation chat={chat} busy={busy} deletion={deletion} />
                  ) : (
                    <>
                      <Link
                        to={`/ask?c=${c.id}`}
                        aria-current={current ? 'true' : undefined}
                        aria-disabled={busy || undefined}
                        onClick={(e) => {
                          if (busy) e.preventDefault()
                        }}
                        className={cx(
                          'block min-w-0 flex-1 border-l-3 p-3 text-left no-underline transition-colors hover:no-underline',
                          busy ? 'cursor-not-allowed opacity-50' : 'hover:bg-surface active:bg-surface',
                          current ? 'border-brand' : 'border-line',
                        )}
                      >
                        <span className={cx('line-clamp-2 break-words text-sm leading-snug text-ink', current && 'font-semibold')}>{c.title}</span>
                        <span className="mt-0.5 block text-xs text-muted">{plural(c.questions, 'question')}</span>
                      </Link>
                      <button
                        type="button"
                        aria-label={`Delete conversation: ${c.title}`}
                        title="Delete conversation"
                        aria-disabled={busy || undefined}
                        onClick={() => deletion.ask(c.id)}
                        className={cx(
                          'flex size-9 shrink-0 items-center justify-center rounded-sm text-muted transition-colors print:hidden max-sm:size-11',
                          busy ? 'cursor-not-allowed opacity-50' : 'hover:bg-surface hover:text-ink active:bg-surface active:text-ink',
                        )}
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
          {all.length > CONVERSATION_LIMIT && (
            <Button variant="ghost" size="sm" className="mt-1 max-sm:h-11" onClick={() => onShowAll(!showAll)} aria-expanded={showAll}>
              {showAll ? 'Show fewer' : `Show ${all.length - CONVERSATION_LIMIT} more`}
              <ChevronDown className={showAll ? 'h-4 w-4 rotate-180' : 'h-4 w-4'} aria-hidden />
            </Button>
          )}
        </>
      )}
    </section>
  )
}

/**
 * The confirmation that takes a conversation's row (D171), as Administration's Reset is confirmed: the question names
 * it, and the sentence describes Delete. Escape in it is its own, as Cancel: the widget leaves a key marked as handled
 * alone, so it stays open.
 */
function DeleteConfirmation({ chat, busy, deletion }: { chat: boolean; busy: boolean; deletion: Deletion }) {
  // Each copy of the list draws its own confirmation, with ids of its own.
  const id = useId()
  return (
    <div
      role="group"
      aria-labelledby={`${id}-question`}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
        e.preventDefault()
        deletion.cancel()
      }}
      className={cx('min-w-0 flex-1 border-l-3 border-caution bg-caution-tint', chat ? 'p-3' : 'px-5 py-4')}
    >
      <p id={`${id}-question`} className="text-sm font-semibold text-ink">
        Delete this conversation?
      </p>
      <p id={`${id}-means`} className="mt-1 text-sm leading-relaxed text-ink">
        It leaves Your conversations, and Loopy will not use it again. Answers already sent to reviewers stay with them.
      </p>
      {deletion.error && (
        <p role="alert" className="mt-3 flex items-start gap-2 border-l-3 border-danger bg-canvas px-3 py-2.5 text-sm text-danger">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {deletion.error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-3">
        {/* While a question is being answered, Delete waits too. */}
        <Button size="sm" className="max-sm:h-11" onClick={deletion.confirm} disabled={deletion.deleting || busy} aria-describedby={`${id}-means`}>
          {deletion.deleting ? 'Deleting…' : 'Delete'}
        </Button>
        <Button variant="secondary" size="sm" className="max-sm:h-11" onClick={deletion.cancel} disabled={deletion.deleting}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

/** Needs attention items listed before "Show more", as on Home. */
const AGENDA_LIMIT = 5

/**
 * What needs the asker as Loopy opens (C1, F7): Home's "Needs attention" items in Home's words and order, the check-ins
 * due, and for an HR business partner Home's logging count and a missing leadership summary. A manager answers the
 * check-ins here (A1's rows, Q15b), in a closed section, so an answer's own rows never show twice on screen; an HR business
 * partner gets a link. Built by rules with no model call, so it stays while Ask is paused (N2). It never takes focus: a
 * polite line says it is there, and it can be hidden. Both layouts draw it, sharing its state, as Your conversations does,
 * but only the one `shown` holds the check-in rows: each row's card keeps its own status and timer, so a hidden twin would
 * offer Confirm on a card already decided and expire it.
 */
function Agenda({
  state,
  chat,
  shown,
  open,
  onOpen,
  showAll,
  onShowAll,
  showAllCloses,
  onShowAllCloses,
}: {
  state: ReturnType<typeof useApi<AgendaDto>>
  chat: boolean
  shown: boolean
  open: boolean
  onOpen: (open: boolean) => void
  showAll: boolean
  onShowAll: (showAll: boolean) => void
  showAllCloses: boolean
  onShowAllCloses: (showAll: boolean) => void
}) {
  const { user } = useAuth()
  const id = useId()
  const d = state.data
  // A manager's rows stay while one holds a card, so recording the last due one keeps its receipt and Undo (F2, F18).
  const rowCount = useAgendaRowCount()
  const hasDue = !!d && (d.due.length > 0 || (d.answerInLoopy && rowCount > 0))
  // C6: what the next quarter add closes, by date; with no prepared quarter left, a sentence says so.
  const closes = d?.closes
  const closing = !!closes && (!closes.next || closes.items.length + closes.notes.length > 0)
  const items = d ? d.attention.length + d.due.length + d.closes.items.length : 0
  const lines = d ? [d.logging, d.summary].flatMap((l) => (l ? [l] : [])) : []
  // X15: the closed block says what it holds, in the words of its own parts.
  const parts = (
    d
      ? ([
          ['Needs attention', d.attention.length],
          ['Check-ins due', d.due.length],
          ...(closes?.next ? [[`Before ${closes.next.label}`, closes.items.length]] : []),
          [BRIEFING_TEXT.reminders, lines.length],
        ] as [string, number][])
      : []
  ).filter(([, n]) => n > 0)
  const title = 'What needs you'
  const heading = (
    <h2 id={`${id}-title`} className={chat ? 'font-sans text-xs font-semibold text-muted' : 'font-serif text-xl font-semibold leading-tight text-ink'}>
      {title}
    </h2>
  )
  return (
    <>
      {/* Mounted empty first, so the line is heard once the block arrives. */}
      <div className="sr-only" aria-live="polite">
        {d && items + lines.length > 0 ? `${title}: ${plural(items, 'item')}` : ''}
      </div>
      {state.error ? (
        <section aria-labelledby={`${id}-title`} className={chat ? undefined : 'mt-8'}>
          <div className="mb-2">{heading}</div>
          <ErrorState error={state.error} onRetry={state.reload} />
        </section>
      ) : (
        d &&
        (items + lines.length > 0 || hasDue || closing) && (
          <section aria-labelledby={`${id}-title`} className={chat ? undefined : 'mt-8'}>
            {/* The label and its toggle share the first line; the closed summary runs under both at the column's full width,
                whole parts wrapping, so no line ends on a separator. */}
            <div className={cx('grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3', chat ? 'border-y border-line py-2' : 'mb-2')}>
              {heading}
              {!open && parts.length > 0 && (
                <p id={`${id}-sum`} className="col-span-2 mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-sm leading-snug text-ink">
                  {parts.map(([label, n], i) => (
                    <Fragment key={label}>
                      {i > 0 && <span className="sr-only">, </span>}
                      <span className="whitespace-nowrap">
                        {label}: <span className="font-semibold">{n}</span>
                      </span>
                    </Fragment>
                  ))}
                </p>
              )}
              {/* The greeting's disclosure look, centred on the label's line: the negative margins keep its target off the row's height. */}
              <button
                type="button"
                className={cx(TEXT_ACTION, 'col-start-2 row-start-1 inline-flex min-h-8 items-center gap-1 max-sm:min-h-11', chat ? '-my-2 max-sm:-my-3.5' : '-my-1')}
                aria-expanded={open}
                aria-controls={`${id}-body`}
                aria-label={`${open ? 'Hide' : 'Show'} what needs you`}
                aria-describedby={!open && parts.length > 0 ? `${id}-sum` : undefined}
                onClick={() => onOpen(!open)}
              >
                {open ? 'Hide' : 'Show'}
                <ChevronDown className={open ? 'h-4 w-4 shrink-0 rotate-180' : 'h-4 w-4 shrink-0'} aria-hidden />
              </button>
            </div>
            <div id={`${id}-body`} hidden={!open} className={cx('space-y-4', chat && 'pt-3')}>
              {d.attention.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-muted">
                    Needs attention <span className="font-normal">{d.attention.length}</span>
                  </p>
                  <ul className="mt-1 divide-y divide-line">
                    {(showAll ? d.attention : d.attention.slice(0, AGENDA_LIMIT)).map((n) => (
                      <li key={`${n.kind}-${n.interventionId}`}>
                        <Link to={attentionLink(n, user.screens)} className="block border-l-3 border-line px-3 py-2.5 text-ink no-underline transition-colors hover:bg-surface hover:no-underline active:bg-surface">
                          <span className="block text-sm font-semibold leading-snug">{n.title}</span>
                          <span className="mt-0.5 block text-sm leading-snug text-ink-soft">{wholeDates(n.text)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {d.attention.length > AGENDA_LIMIT && (
                    <Button variant="ghost" size="sm" className="mt-1 max-sm:h-11" onClick={() => onShowAll(!showAll)} aria-expanded={showAll}>
                      {showAll ? 'Show fewer' : `Show ${d.attention.length - AGENDA_LIMIT} more`}
                      <ChevronDown className={showAll ? 'h-4 w-4 rotate-180' : 'h-4 w-4'} aria-hidden />
                    </Button>
                  )}
                </div>
              )}
              {hasDue &&
                (d.answerInLoopy ? (
                  <div className="border-y border-line">
                    <Collapsible
                      title={
                        <>
                          Check-ins due <span className="font-normal text-muted">{d.due.length}</span>
                        </>
                      }
                    >
                      {shown && <InlineCheckIns answerId={AGENDA_ROWS} />}
                    </Collapsible>
                  </div>
                ) : (
                  <div>
                    <p className="text-xs font-semibold text-muted">
                      Check-ins due <span className="font-normal">{d.due.length}</span>
                    </p>
                    <TextLink to="/check-ins" className={`mt-1 ${LINK_TARGET}`}>
                      Go to check-ins
                    </TextLink>
                  </div>
                ))}
              {lines.length > 0 && (
                <ul className="space-y-2">
                  {lines.map((l) => (
                    <li key={l.link}>
                      <TextLink to={l.link} className={LINK_TARGET}>
                        {l.text}
                      </TextLink>
                    </li>
                  ))}
                </ul>
              )}
              {closing &&
                (closes!.next ? (
                  <div>
                    <p className="text-xs font-semibold text-muted">{CLOSES_TEXT.heading(closes!.next.label, formatLongDate(closes!.next.arrives))}</p>
                    {closes!.items.length > 0 && (
                      <ul className="mt-1 divide-y divide-line">
                        {(showAllCloses ? closes!.items : closes!.items.slice(0, AGENDA_LIMIT)).map((c) => (
                          <li key={c.text}>
                            <Link to={c.link} className="block border-l-3 border-line px-3 py-2.5 text-sm leading-snug text-ink no-underline transition-colors hover:bg-surface hover:no-underline active:bg-surface max-sm:min-h-11 max-sm:py-3">
                              {wholeDates(c.text)}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                    {closes!.items.length > AGENDA_LIMIT && (
                      <Button variant="ghost" size="sm" className="mt-1 max-sm:h-11" onClick={() => onShowAllCloses(!showAllCloses)} aria-expanded={showAllCloses}>
                        {showAllCloses ? 'Show fewer' : `Show ${closes!.items.length - AGENDA_LIMIT} more`}
                        <ChevronDown className={showAllCloses ? 'h-4 w-4 rotate-180' : 'h-4 w-4'} aria-hidden />
                      </Button>
                    )}
                    {closes!.notes.map((n) => (
                      <p key={n} className="mt-2 text-sm leading-snug text-ink-soft">
                        {n}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-ink-soft">{CLOSES_TEXT.none}</p>
                ))}
            </div>
          </section>
        )
      )}
    </>
  )
}

function PausedPanel({ message, overdue, question }: { message: string; overdue?: number; question: string }) {
  const { user, meta } = useAuth()
  // The server's message starts with "Ask is paused"; the heading already says so.
  const rest = message.replace(/^Ask is paused(?::|\s+because)?\s*/i, '')
  const detail = rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : 'The AI service is unavailable right now.'
  // X12: the pages of the teams and entries the refused question names, by P4's rules (entries from the role's own list,
  // read only when it names one), so its result is still one tap away.
  const entries = useApi<InterventionsDto>(entriesNamed(question).length ? '/interventions' : null, { recall: false })
  const named = namedLinks(question, user.role, meta.teams, entries.data?.interventions.map((x) => x.id))
  return (
    <div className="flex items-start gap-3 bg-surface p-4 @min-[40rem]/ask:p-5">
      <PauseCircle className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
      <div>
        <div role="status">
          <p className="text-sm font-semibold text-ink">Ask is paused</p>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            {detail}
            {/other screen/i.test(detail) ? '' : ' Every other screen still works.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
            <TextLink to="/interventions" className={LINK_TARGET}>
              Go to interventions
            </TextLink>
            <TextLink to="/teams" className={LINK_TARGET}>
              Go to team results
            </TextLink>
          </div>
        </div>
        {/* Outside the status too, so entries that load later never read the pause out again. */}
        {named.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
            {named.map((l) => (
              <TextLink key={l.to} to={l.to} className={LINK_TARGET}>
                {l.text}
              </TextLink>
            ))}
          </div>
        )}
        {/* N2: the work that never needed the AI stays one tap away, with Home's overdue count. Outside the status, so a
            count that loads or changes later never reads the pause out again. */}
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
          {user.screens.includes('log') && (
            <TextLink to="/log" className={LINK_TARGET}>
              Log intervention
            </TextLink>
          )}
          {user.screens.includes('checkins') && (
            <TextLink to="/check-ins" className={LINK_TARGET}>
              {overdue ? `Check-ins: ${overdue} overdue` : 'Go to check-ins'}
            </TextLink>
          )}
        </div>
      </div>
    </div>
  )
}

function AskError({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-start gap-3 border-l-3 border-danger bg-canvas p-4">
      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden />
      <div>
        <p className="text-sm font-semibold text-ink">The question could not be answered</p>
        <p className="mt-1 text-sm text-ink-soft">{message}</p>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- conversation

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] whitespace-pre-line break-words bg-surface px-4 py-3 text-base leading-relaxed text-ink @min-[40rem]/ask:max-w-[75%] @max-[40rem]/ask:text-sm @max-[40rem]/ask:leading-normal">{text}</p>
    </div>
  )
}

function AgentBubble({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-3">
      {/* ImpactLoop's own symbol, not a sparkle in a tinted circle, level with the reply's first line: items-start keeps
          the row from stretching the image down the whole reply. */}
      <span className="hidden w-12 shrink-0 items-start justify-center pt-0.5 @min-[40rem]/ask:flex" aria-hidden>
        <LoopMark />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

function RetractedNotice({ onAskAgain, busy }: { onAskAgain: () => void; busy: boolean }) {
  return (
    <div className="flex items-start gap-3 bg-surface p-4">
      <Undo2 className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
      <div>
        <p className="text-sm font-semibold text-ink">Retracted by a reviewer</p>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">A reviewer removed this answer after checking it, so it is no longer shown.</p>
        <Button variant="secondary" size="sm" className="mt-3 max-sm:h-11" onClick={onAskAgain} disabled={busy}>
          Ask again
        </Button>
      </div>
    </div>
  )
}

/** One answer, drawn again only when it changes: typing the next question leaves the answers and charts above alone. */
const AnswerView = memo(function AnswerView({ answer }: { answer: AnswerDto }) {
  const notes = answer.notes ?? []
  const withheld = answer.checkStatus === 'withheld'
  return (
    <div className="space-y-4">
      {answer.page && <PageChip answer={answer} />}
      {/* A reopened action turn stores its code-built summary as both (F3): it shows once, as the question. */}
      {answer.restatement && answer.restatement !== answer.question && <p className="max-w-xl break-words text-pretty text-sm leading-snug text-muted @max-[40rem]/ask:text-xs @max-[40rem]/ask:leading-normal">{answer.restatement}</p>}
      {withheld ? (
        <WithheldNotice notes={notes} />
      ) : (
        <>
          {notes.length > 0 && (
            <ul className="space-y-2">
              {notes.map((n) => (
                <li key={n} className="flex items-start gap-2 bg-surface px-3 py-2 text-sm leading-snug text-ink-soft">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
                  {n}
                </li>
              ))}
            </ul>
          )}
          <AnswerContent answer={answer} />
          <FollowUps answer={answer} />
        </>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <div className="min-w-0 flex-1 @max-[40rem]/ask:basis-full">
          {/* A pointer to logging mode answers nothing, so there is nothing to rate or flag (X7). */}
          {!answer.mode && <RateFlag answerId={answer.id} rating={answer.rating} flagged={answer.flagged} review={answer.review} />}
        </div>
        <span className="shrink-0 whitespace-nowrap text-xs text-muted">Synthetic data</span>
      </div>
    </div>
  )
})

/**
 * N3 (b): under the newest answer only, a manager's live starters for the teams it shows (followUps), each sent to the
 * rules' reader as the starters above are. Built as shown, never stored; one recorded leaves as the starters reload.
 */
function FollowUps({ answer }: { answer: AnswerDto }) {
  const newest = useContext(Newest) === answer.id
  const starters = useContext(Starters)
  const id = useId()
  const texts = newest ? followUps(starters.texts, answer) : []
  if (!texts.length) return null
  return (
    <div>
      <p id={id} className="text-xs font-semibold text-muted">
        Next
      </p>
      <ul aria-labelledby={id} className="mt-1 divide-y divide-line">
        {texts.map((text) => (
          <li key={text}>
            <button type="button" onClick={() => starters.run(text)} disabled={starters.busy} className={LIST_ROW}>
              <span aria-hidden className="shrink-0 border-l-3 border-line" />
              <span className="py-3">{text}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * P2: the record on the screen that the question was read about, built by code. On the newest turn, Remove asks the
 * question again without the page; a change's turn keeps its target, since the page named it.
 */
function PageChip({ answer }: { answer: AnswerDto }) {
  const askAgain = useContext(AskAgain)
  const removable = useContext(Newest) === answer.id && !answer.proposal && !answer.handoff
  const p = answer.page!
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Chip tone="neutral">About this page: {p.kind === 'intervention' ? p.id : `Team ${p.id}`}</Chip>
      {removable && (
        <button type="button" aria-label="Remove, and ask again without this page" onClick={() => askAgain(answer.question, { page: false })} className={cx(TEXT_ACTION, 'min-h-6 max-sm:min-h-11')}>
          Remove
        </button>
      )}
    </div>
  )
}

function WithheldNotice({ notes }: { notes: string[] }) {
  const lines = notes.length ? notes : ['It may have shown information outside your scope or below the privacy minimum. A reviewer will check it.']
  return (
    <div className="flex items-start gap-3 bg-surface p-4">
      <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
      <div>
        <p className="text-sm font-semibold text-ink">Answer withheld</p>
        {lines.map((n) => (
          <p key={n} className="mt-1 text-sm leading-relaxed text-ink-soft">
            {n}
          </p>
        ))}
      </div>
    </div>
  )
}

/** A streamed card as an answer to draw: the rules' blocks and none of the model's words, which wait for the check (S3). */
const cardAnswer = (card: Extract<AskProgress, { type: 'card' }>): AnswerDto => ({
  ...card,
  id: 0,
  conversationId: '',
  question: '',
  restatement: '',
  explanation: null,
  explanationSource: 'rule-based',
  library: [],
  decline: null,
  clarifyingQuestion: null,
  notes: [],
  checkStatus: 'passed',
  model: '',
  synthetic: true,
  fromCache: false,
  latencyMs: 0,
})

function AnswerContent({ answer }: { answer: AnswerDto }) {
  const verdicts = answer.verdicts ?? []
  const library = answer.library ?? []
  const verdictType = answer.answerType === 'verdict' || answer.answerType === 'completion'
  const single = verdictType && verdicts.length === 1
  const several = verdictType && verdicts.length > 1
  // E1: every card is one team's, so that team's review brief is one link away, once, under the last card.
  const oneTeam = verdictType && verdicts.length > 0 && verdicts.every((v) => v.teamId === verdicts[0].teamId)
  const clarify = answer.answerType === 'clarify'
  const showExplanation = !!answer.explanation && !single && !(clarify && answer.explanation === answer.clarifyingQuestion)
  // P3: the filtered views the server built; an answer stored before them keeps each block's own link.
  const linkOf = (kind: AnswerLink['kind']) => answer.links?.find((l) => l.kind === kind)
  const more = linkOf('interventions')
  return (
    <>
      {showExplanation && (
        <div>
          <p className="max-w-xl break-words text-pretty text-base leading-relaxed text-ink @max-[40rem]/ask:text-sm @max-[40rem]/ask:leading-normal">{wholeDates(answer.explanation ?? '')}</p>
          {several && <p className="mt-1 text-xs text-muted">{explanationSourceLabel(answer.explanationSource)}</p>}
        </div>
      )}
      {answer.clarifyingQuestion && <ClarifyBox answer={answer} />}
      {answer.proposal && <AnswerCard proposal={answer.proposal} />}
      {answer.handoff && <HandoffLinks handoff={answer.handoff} />}
      {answer.mode && <ModeSwitch answer={answer} />}
      {/* A3: the entry's open rows, live, with the cards this reply placed on them, each confirmed on its own. */}
      {answer.checkIns && <InlineCheckIns ids={answer.checkIns.ids} answerId={answer.id} placed={answer.checkIns.placed} />}
      {/* G6: one save's entries for several teams, the line and its count built by code. */}
      {answer.links
        ?.filter((l) => l.kind === 'rollout')
        .map((l) => (
          <div key={l.to} className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <p className="text-sm text-ink-soft">{l.line}</p>
            <TextLink to={l.to} className={LINK_TARGET}>
              {l.text}
            </TextLink>
          </div>
        ))}
      {single && <VerdictBlock v={verdicts[0]} answer={answer} single brief={oneTeam} />}
      {several && (
        <div className="space-y-8">
          {/* Teams are listed alphabetically, never ranked. */}
          {[...verdicts].sort((x, y) => x.teamName.localeCompare(y.teamName) || x.typeLabel.localeCompare(y.typeLabel)).map((v, i, all) => (
            <VerdictBlock key={v.interventionId} v={v} answer={answer} brief={oneTeam && i === all.length - 1} />
          ))}
        </div>
      )}
      {verdictType && more && <MoreOnInterventions shown={verdicts.length} link={more} />}
      {answer.trend && <TrendBlock trend={answer.trend} link={linkOf('team')} />}
      {answer.playbook && <PlaybookBlock pb={answer.playbook} focusChoice={answer.answerType === 'general'} link={linkOf('playbook')} />}
      {answer.summary && <SummaryBlock summary={answer.summary} />}
      {/* G1: a typed "What should we expand?" opens the same decision view as the starter, read live. */}
      {answer.portfolio && <PortfolioBlock />}
      {/* P6: a typed request for a team's review opens the same review set as the starter, read live. E3: planned dates. */}
      {answer.scene && <SceneBlock teamId={answer.scene.teamId} />}
      {answer.timeline && <TimelineBlock timeline={answer.timeline} />}
      {library.length > 0 && <LibraryBlock entries={library} />}
      {answer.decline && (
        // A rule-only note, so ImpactLoop's reply does not read like the asker's gray question.
        <div className="border-l-3 border-subtle py-1 pl-4 @min-[40rem]/ask:pl-5">
          <p className="text-base font-semibold text-ink @max-[40rem]/ask:text-sm">Why ImpactLoop does not answer this</p>
          <p className="mt-1 max-w-xl text-pretty text-base leading-relaxed text-ink @max-[40rem]/ask:text-sm @max-[40rem]/ask:leading-normal">{answer.decline.reason}</p>
          <p className="mt-3 text-base font-semibold text-ink @max-[40rem]/ask:text-sm">What you can ask instead</p>
          <p className="mt-1 max-w-xl text-pretty text-base leading-relaxed text-ink @max-[40rem]/ask:text-sm @max-[40rem]/ask:leading-normal">{answer.decline.alternative}</p>
        </div>
      )}
    </>
  )
}

/**
 * Loopy's one question (FR-04). A4: while it is the newest turn and awaits its answer, the choices code built are rows to
 * tap, each sending its id as a pick, never text; an older one lists them as text.
 */
function ClarifyBox({ answer }: { answer: AnswerDto }) {
  const pick = useContext(AskAgain)
  const live = useContext(Newest) === answer.id
  const options = answer.options ?? []
  return (
    <div className="border-l-3 border-brand bg-brand-tint px-5 py-4 @max-[40rem]/ask:px-4 @max-[40rem]/ask:py-3">
      <p className="text-xs font-semibold text-muted">One question first</p>
      <p className="mt-1 font-serif text-xl font-semibold leading-snug text-ink @max-[40rem]/ask:text-lg">{answer.clarifyingQuestion}</p>
      {live && options.length > 0 ? (
        <>
          <p className="mt-1 text-sm text-ink-soft">Tap one, or type your answer in the question box below.</p>
          <ul aria-label="Choices" className="mt-2 divide-y divide-line border-y border-line bg-canvas">
            {options.map((o) => (
              <li key={o.id}>
                <button type="button" onClick={() => pick(o.label, { pick: o.id })} className={LIST_ROW}>
                  <span aria-hidden className="shrink-0 border-l-3 border-line" />
                  <span className="py-3">{o.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          {options.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-sm text-ink-soft">
              {options.map((o) => (
                <li key={o.id}>{o.label}</li>
              ))}
            </ul>
          )}
          <p className="mt-1 text-sm text-ink-soft">Type your answer in the question box below.</p>
        </>
      )}
    </div>
  )
}

/** P1: the entry's own panel one tap away, built by code; only that page's Confirm stop or Save correction writes. */
function HandoffLinks({ handoff }: { handoff: NonNullable<AnswerDto['handoff']> }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
      {handoff.links.map((l) => (
        <TextLink key={l.to} to={l.to} state={l.state} className={LINK_TARGET}>
          {l.text}
        </TextLink>
      ))}
    </div>
  )
}

/**
 * Q3a, A3 (X7): a request to log, or to catch up on check-ins, typed as a question. Logging mode one tap away, with the
 * words typed in while this is the reply they got (a reopened turn stores only its summary, which is both its question and
 * its restatement), and the page. No mode while reviewers pause Loopy's actions (I5).
 */
function ModeSwitch({ answer }: { answer: AnswerDto }) {
  const { user, meta } = useAuth()
  const logWith = useContext(LogWith)
  const words = answer.question !== answer.restatement ? answer.question : ''
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
      {user.screens.includes('log') && !meta.modes.pauseActions && (
        <Button variant="secondary" size="sm" className="max-sm:h-11 max-sm:w-full" onClick={() => logWith(words)}>
          <Plus className="h-4 w-4" aria-hidden /> Log an intervention
        </Button>
      )}
      {answer.mode === 'checkins' ? (
        <TextLink to="/check-ins" className={LINK_TARGET}>
          Go to check-ins
        </TextLink>
      ) : (
        user.screens.includes('log') && (
          <TextLink to="/log" className={LINK_TARGET}>
            Open the Log form
          </TextLink>
        )
      )}
    </div>
  )
}

/** P3: "Showing 4 of N", then Interventions filtered as the answer found them, the count the page itself lists. */
function MoreOnInterventions({ shown, link }: { shown: number; link: AnswerLink }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
      {link.of !== undefined && <p className="text-sm text-ink-soft">{`Showing ${shown} of ${link.of}`}</p>}
      <TextLink to={link.to} className={LINK_TARGET}>
        {link.text}
      </TextLink>
    </div>
  )
}

// ---------------------------------------------------------------- verdict and completion answers

/**
 * In a narrow window (the small window, a phone) an answer's parts sit on the open chat column instead of in boxes inside
 * the window's own frame (D168), each under Gallup's 3 px ink rule, as its key figures are: a team's result block starts
 * with it (its card then has no frame), and a chart or summary card becomes the rule and white space.
 */
const NARROW_RULE = '@max-[40rem]/ask:border-t-3 @max-[40rem]/ask:border-ink @max-[40rem]/ask:pt-3'
const NARROW_RULED_CARD = '@max-[40rem]/ask:border-x-0 @max-[40rem]/ask:border-b-0 @max-[40rem]/ask:border-t-3 @max-[40rem]/ask:border-ink @max-[40rem]/ask:px-0 @max-[40rem]/ask:pt-3 @max-[40rem]/ask:pb-0'
const NARROW_FLAT_CARD = '@max-[40rem]/ask:border-0 @max-[40rem]/ask:p-0'

function VerdictBlock({ v, answer, single = false, brief = false }: { v: AnswerVerdict; answer: AnswerDto; single?: boolean; brief?: boolean }) {
  const { user, meta } = useAuth()
  const hidden = v.assessment.state === 'not-reportable'
  const a: ShownAssessment = single ? { ...v.assessment, explanation: answer.explanation ?? v.assessment.explanation } : v.assessment
  const descriptive = a.state !== 'verdict' || !!a.paused
  const details: { key: string; title: ReactNode; body: ReactNode }[] = []
  if (!hidden && a.caveats.length)
    details.push({
      key: 'caveats',
      title: (
        <>
          Caveats <span className="font-normal text-muted">{a.caveats.length}</span>
        </>
      ),
      body: <CaveatsList a={a} />,
    })
  if (!hidden) details.push({ key: 'work', title: 'Show your work', body: <ShowYourWork a={a} /> })
  if (v.discussion) details.push({ key: 'discussion', title: 'Discussion questions', body: <DiscussionQuestions discussion={v.discussion} reviewQuestions={meta.reviewQuestions} notice={meta.gallupNotice} /> })
  // A1: answers in Loopy, for a manager (Q15b): open under a card with no verdict label, in a closed section under one with a label.
  const checkIns = useCheckInRows(v, answer.id)
  const answerHere = !!checkIns?.answerable && checkIns.rows.length > 0
  if (answerHere && !descriptive)
    details.push({
      key: 'check-ins',
      title: (
        <>
          Check-ins due <span className="font-normal text-muted">{checkIns.rows.length}</span>
        </>
      ),
      body: <InlineCheckIns v={v} answerId={answer.id} question={answer.question} />,
    })

  // A2: the next step's own links, picked by code from the card's own fields after the reviewer modes, never from the model
  // or the next-step text. A manager who answers check-ins here gets A1's rows instead of Record check-ins, and the link
  // shows only while rows may be due (D178): as they load, or once one is.
  const entry = entryOf(v, a, meta)
  const links = nextStepLinks(a, entry, { role: user.role, canLog: user.screens.includes('log') && (entry.type === 'Other' || meta.menu.some((m) => m.type === entry.type && m.status === 'Active')), teams: meta.teams.length }).filter((l) =>
    l.kind === 'checkins' ? !answerHere && (!checkIns || checkIns.rows.length > 0) : !!(entry.focusItem && entry.outcome && entry.teamFunction),
  )

  // A5: on a reopened answer, a card whose rules-based result has moved on since says so first, with Ask again.
  const askAgain = useContext(AskAgain)
  const changed = !!answer.resultChanged?.includes(v.interventionId)

  return (
    <section aria-label={`${v.typeLabel} on ${v.teamName}`} className={cx('space-y-4', NARROW_RULE)}>
      {changed && (
        <div className="flex items-start gap-2 bg-surface px-3 py-2 text-sm leading-snug text-ink-soft">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
          <div className="min-w-0">
            <p>{RESULT_CHANGED_NOTE}</p>
            <Button variant="secondary" size="sm" className="mt-2 max-sm:h-11 max-sm:w-full" onClick={() => askAgain(answer.question)}>
              Ask again
            </Button>
          </div>
        </div>
      )}
      {single ? (
        <>
          <p className="text-xs font-semibold text-muted">
            {v.teamName} · {v.typeLabel}
          </p>
          {/* Not reportable: the privacy panel below states the reason, so the card does not repeat it. */}
          <VerdictCard a={hidden ? { ...a, missing: [] } : a} source={answer.explanationSource} />
        </>
      ) : (
        <Card className={cx('px-4 py-4 @min-[40rem]/ask:px-5', NARROW_FLAT_CARD)}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            {/* A heading, as a single answer's verdict is, so heading navigation moves from one team's result to the next. */}
            <h2 className="font-serif text-xl font-semibold leading-snug text-ink @max-[40rem]/ask:text-lg">
              {v.teamName} · {v.typeLabel}
            </h2>
            {/* Long state labels (for example under reviewer modes) wrap instead of overflowing a phone screen. */}
            <span className="max-w-full [&>span]:whitespace-normal!">
              <VerdictBadge a={a} size="sm" />
            </span>
          </div>
          {!hidden && (
            <>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                <TierBadge a={a} />
                {a.confidence && <ConfidenceMeter confidence={a.confidence} />}
              </div>
              {a.lines.length > 0 && (
                <div className="mt-2 divide-y divide-line">
                  {a.lines.map((l) => (
                    <ResultLineRow key={l.measure} line={l} tier={a.tier} descriptive={descriptive} />
                  ))}
                </div>
              )}
              {a.missing.length > 0 && (
                <ul className="mt-2 space-y-1 text-sm leading-snug text-ink-soft">
                  {a.missing.map((m) => (
                    <li key={m}>{wholeDates(m)}</li>
                  ))}
                </ul>
              )}
              {a.earliestVerdictDate && (
                <p className="mt-2 text-sm font-semibold text-ink">
                  Earliest verdict date: <span className="whitespace-nowrap">{formatDate(a.earliestVerdictDate)}</span>
                </p>
              )}
            </>
          )}
        </Card>
      )}

      {hidden ? (
        <PrivacyPanel teamName={v.teamName} reason={v.assessment.missing[0]} belowMinimum={v.assessment.belowPrivacyMinimum} />
      ) : (
        v.charts.length > 0 && (
          // Charts sit on open white, as on Gallup News, not in another box.
          <section>
            <ChartSwitcher charts={v.charts} teamName={v.teamName} />
          </section>
        )
      )}
      <NextStepCard
        a={a}
        action={
          links.length > 0 && (
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              {links.map((l) => (
                <TextLink key={l.kind} to={l.to} state={l.state} className="text-balance">
                  {l.text}
                </TextLink>
              ))}
            </div>
          )
        }
      />
      {details.length > 0 && (
        <div className="border-y border-line">
          {details.map((d) => (
            <Collapsible key={d.key} title={d.title}>
              {d.body}
            </Collapsible>
          ))}
        </div>
      )}
      {answerHere && descriptive && <InlineCheckIns v={v} answerId={answer.id} question={answer.question} />}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <TextLink to={`/interventions/${v.interventionId}`}>Open intervention</TextLink>
        {brief && <TextLink to={briefLink(v.teamId)}>Open {v.teamName}’s review brief</TextLink>}
      </div>
    </section>
  )
}

/**
 * A2: the entry as its card carries it: its type (an "Other" entry's name follows "Other: " in its label, as the engine
 * writes it), the result's focus item and outcome lines, its team's function, and whether its check-ins are open (active,
 * before its final verdict date). A field the card lacks stays empty, and no link is built from it.
 */
function entryOf(v: AnswerVerdict, a: ShownAssessment, meta: MetaDto): NextStepEntry {
  const other = v.typeLabel.startsWith('Other: ')
  return {
    id: v.interventionId,
    type: other ? 'Other' : v.typeLabel,
    otherName: other ? v.typeLabel.slice('Other: '.length) : null,
    focusItem: a.lines.find((l) => l.role === 'Focus item')?.measure ?? '',
    outcome: a.lines.find((l) => l.role === 'Intended outcome')?.measure ?? '',
    teamFunction: meta.teams.find((t) => t.id === v.teamId)?.function ?? ('' as NextStepEntry['teamFunction']),
    open: v.status === 'Active' && !(a.finalVerdictDate && a.finalVerdictDate <= meta.currentDate),
  }
}

/**
 * Privacy panel for a not-reportable result. The shared panel's wording assumes the team has fewer than
 * 4 members; when the server gives another privacy reason (too few survey responses), that reason is shown.
 */
function PrivacyPanel({ teamName, reason, belowMinimum }: { teamName: string; reason?: string; belowMinimum?: boolean }) {
  // Answers stored before the flag existed (audit 12) still carry only the reason's words.
  if (!reason || (belowMinimum ?? /members/i.test(reason))) return <SuppressedPanel teamName={teamName} compact />
  return (
    <div className="flex items-start gap-3 bg-surface p-4">
      <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
      <div>
        <p className="text-balance text-sm font-semibold text-ink">Not reportable: below the privacy minimum</p>
        <p className="mt-1 max-w-xl text-pretty text-sm leading-relaxed text-ink-soft">{reason} The team can still log interventions and record check-ins.</p>
      </div>
    </div>
  )
}

function ChartSwitcher({ charts, teamName }: { charts: InterventionChart[]; teamName: string }) {
  const [tab, setTab] = useState('0')
  const panelId = useId()
  const chart = charts[Number(tab)] ?? charts[0]
  const plotted = chart.points.some((p) => typeof p.team === 'number')
  return (
    <div>
      {charts.length > 1 && (
        <div className="mb-4">
          <Tabs label="Chart measure" value={tab} onChange={setTab} options={charts.map((c, i) => ({ value: String(i), label: c.role }))} panelId={panelId} />
        </div>
      )}
      <div {...tabPanelProps(panelId, tab, charts.length > 1)}>
        {plotted ? (
          <BeforeAfterChart chart={chart} teamLabel={teamName} height={220} />
        ) : (
          <p className="text-sm text-ink-soft">No reportable values for {chart.name} yet, so there is nothing to chart.</p>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- other answer types

function trendFormat(measure: string) {
  if (measure === 'work_completed') return { decimals: 0, suffix: '' }
  return { decimals: measureMeta(measure).decimals, suffix: measure === 'turnover' || measure === 'absenteeism' || measure === 'response' ? '%' : '' }
}

function TrendBlock({ trend, link = { kind: 'team', text: 'Open team results', to: `/teams/${trend.teamId}` } }: { trend: NonNullable<AnswerDto['trend']>; link?: AnswerLink }) {
  if (trend.suppressed) return <SuppressedPanel teamName={trend.teamName} />
  const { decimals, suffix } = trendFormat(trend.measure)
  const data = trend.points.map((p) => ({ label: p.label, value: p.value }))
  const known = data.filter((d): d is { label: string; value: number } => typeof d.value === 'number')
  const latest = known[known.length - 1]
  const title = `${trend.measureName} by ${trend.granularity}`
  if (!latest)
    return (
      <EmptyState
        title="Nothing to chart yet"
        text={`${trend.teamName} has no reportable values for ${trend.measureName} in this period. The team results view shows every other measure.`}
        action={<TextLink to={link.to}>{link.text}</TextLink>}
      />
    )
  return (
    <Card className={cx('p-4 @min-[40rem]/ask:p-5', NARROW_RULED_CARD)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-base font-bold text-ink @max-[40rem]/ask:text-sm">
          {trend.teamName} · {title}
        </p>
        <p className="tabular text-sm text-ink-soft">
          Latest ({latest.label}): {latest.value.toFixed(decimals)}
          {suffix}
        </p>
      </div>
      <div className="mt-3">
        <TrendChart data={data} label={`${trend.teamName} ${title}`} decimals={decimals} suffix={suffix} height={180} seriesLabel={trend.teamName} />
      </div>
      <TextLink to={link.to} className="mt-3">
        {link.text}
      </TextLink>
    </Card>
  )
}

function PlaybookBlock({ pb, focusChoice, link }: { pb: NonNullable<AnswerDto['playbook']>; focusChoice: boolean; link?: AnswerLink }) {
  const outcome = pb.outcome === 'all' ? 'all intended outcomes' : (OUTCOMES.find((o) => o.id === pb.outcome)?.intendedOutcome.toLowerCase() ?? pb.outcome)
  const bars = pb.cells.filter((c) => !c.suppressed).map((c) => ({ name: `${c.type} · ${c.function}`, ...c.counts }))
  return (
    <Card className={cx('p-4 @min-[40rem]/ask:p-5', NARROW_RULED_CARD)}>
      <p className="text-base font-bold text-ink @max-[40rem]/ask:text-sm">Playbook verdict counts by type · {outcome}</p>
      {bars.length ? (
        <div className="mt-3">
          <VerdictBars data={bars} height={Math.max(140, bars.length * 52)} label={`Playbook verdict counts by type · ${outcome}`} />
        </div>
      ) : (
        // A cell is hidden for too few teams, by the subtraction rule, when withdrawn or while verdicts are paused, so the
        // sentence claims no team count (teams-2, D93).
        <p className="mt-2 text-sm text-ink-soft">No intervention type can be shown for this outcome yet.</p>
      )}
      <p className="mt-3 text-xs leading-relaxed text-muted">Cells with fewer than {pb.minimumTeams} teams are hidden. Unsuccessful results are included.</p>
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
        <TextLink to={link?.to ?? '/playbook'}>Open the playbook</TextLink>
        {focusChoice && <TextLink to="/teams">Open team results</TextLink>}
      </div>
    </Card>
  )
}

function SummaryBlock({ summary }: { summary: NonNullable<AnswerDto['summary']> }) {
  const { user } = useAuth()
  const f = summary.facts
  const few = `fewer than ${PLAYBOOK_MIN} teams`
  const units = f.units.length ? new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(f.units) : null
  return (
    <Card className={cx('p-4 @min-[40rem]/ask:p-5', NARROW_RULED_CARD)}>
      <p className="text-xs font-semibold text-muted">
        {f.quarterLabel}
        {units ? ` · ${units}` : ''}
      </p>
      <div className="mt-3 grid gap-x-8 gap-y-5 @min-[40rem]/ask:grid-cols-2">
        <div>
          <p className="text-sm font-semibold text-ink">Verdicts</p>
          <dl className="mt-1 divide-y divide-line">
            {f.verdictCounts.map((c) => (
              <div key={c.label} className="flex items-baseline justify-between gap-4 py-2 text-sm">
                <dt className="text-ink-soft">{c.label}</dt>
                <dd className={cx('tabular whitespace-nowrap', c.teams === null ? 'text-muted' : 'font-semibold text-ink')}>{c.teams === null ? few : `${c.teams} teams`}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div>
          <p className="text-sm font-semibold text-ink">Recommendation by type</p>
          <dl className="mt-1 divide-y divide-line">
            {f.byType.map((t) => (
              <div key={t.type} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 text-sm">
                <dt className="text-ink-soft">{t.type}</dt>
                <dd className={t.recommendation ? 'font-semibold text-ink' : 'text-muted'}>{t.recommendation ?? `Verdicts from ${few}`}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      {user.screens.includes('summary') && (
        <TextLink to="/summary" className="mt-4">
          {summary.approvedId ? 'Open the approved summary' : 'Open the leadership summary'}
        </TextLink>
      )}
    </Card>
  )
}

function LibraryBlock({ entries }: { entries: AnswerDto['library'] }) {
  return (
    <div className="space-y-3">
      {entries.map((e) => (
        <div key={e.id} className="border-l-3 border-line pl-4">
          <p className="text-sm font-semibold text-ink">{e.title}</p>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">{e.body}</p>
          <p className="mt-1 text-xs text-muted">{e.source}</p>
        </div>
      ))}
      {/* P3: method entries live on the library's Measures and methods tab. */}
      <TextLink to="/library?tab=measures">Open the library</TextLink>
    </div>
  )
}
