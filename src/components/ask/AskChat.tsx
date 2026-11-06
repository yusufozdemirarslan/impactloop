import { memo, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from 'react'
import { Link } from 'react-router'
import { AlertCircle, ChevronDown, EyeOff, Info, Loader2, PauseCircle, Plus, ShieldAlert, Undo2 } from 'lucide-react'
import { measureMeta, OUTCOMES, PLAYBOOK_MIN, type AnswerDto, type AnswerVerdict, type AskHistoryDto, type ConversationsDto, type InterventionChart, type ShownAssessment } from '../../types'
import { useAiPause } from '../../lib/aiPause'
import { api, ApiError, useApi } from '../../lib/api'
import { formatDate, plural } from '../../lib/format'
import { confirmWidgetDiscard } from '../../lib/unsaved'
import { wholeDates } from '../../lib/wholeDates'
import { ASK_PAUSED } from '../../../shared/ai'
import { useAuth } from '../layout/AuthContext'
import { FooterContent } from '../layout/FooterContent'
import { LoopMark } from '../layout/Logo'
import { FieldError, fieldErrorId, useFocusAfterRender } from '../ui/fields'
import { Button, buttonColors, Card, Chip, cx, SuppressedPanel, tabPanelProps, Tabs, TextLink } from '../ui/primitives'
import { EmptyState, ErrorState, LoadingState } from '../ui/states'
import { useToast } from '../ui/Toast'
import { CaveatsList, ConfidenceMeter, DiscussionQuestions, explanationSourceLabel, NextStepCard, RateFlag, ResultLineRow, ShowYourWork, TierBadge, VerdictBadge, VerdictCard } from '../ui/verdict'
import { BeforeAfterChart, TrendChart, VerdictBars } from '../charts/charts'
import { CONVERSATION_ID, QUESTION_MAX } from './address'

// Ask's conversation, as the Ask widget shows it (D165): the Ask page's content and behavior, moved here when Ask left the
// top bar. One instance is mounted when the widget first opens and stays mounted while it is closed, so the conversation,
// the draft, a typed flag reason and an answer still on its way all survive closing, the switch between the compact and
// the full view, and page changes. The view only changes classes: the layout follows the widget's width (the named
// container "ask"), not the window's.

// The open conversation is remembered per user and role in this browser, so a returning asker sees reviewer outcomes
// (such as a retraction) on the answers they asked. The server keeps every conversation; "Your conversations" reopens them.
const storageKey = (userId: number, role: string) => `impactloop.ask.conversation.${userId}.${role}`
/** Conversations listed before "Show more", as on Home's "Needs attention". */
const CONVERSATION_LIMIT = 5
/** The shortest question the server answers. */
const QUESTION_MIN = 3
/** The question box's message, under it, while a question is too short (UX-06). */
const SHORT_ID = fieldErrorId('ask', 'question')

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

/** A conversation to open, or a question to type in, from an /ask address or link (src/components/ask/address.ts). */
export interface AskRequest {
  id: number
  conversation: string | null
  draft: string | null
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
  const { user } = useAuth()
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
  const suggestions = useApi<{ suggestions: string[] }>('/ask/suggestions', { recall: false })
  const conversations = useApi<ConversationsDto>('/ask/conversations', { recall: false })
  // useApi keeps the last response while the next loads, so the one on screen when another conversation opened never
  // counts again: reopening a conversation waits for its turns as they are now.
  const [superseded, setSuperseded] = useState<AskHistoryDto | undefined>(undefined)

  const [turns, setTurns] = useState<AnswerDto[]>([])
  // A question handed over in a link (?q=, from Home's Start here card) is typed in for the asker, never sent.
  const [draft, setDraft] = useState(() => request?.draft ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [paused, setPaused] = useState<string | null>(null)
  // Why the AI is paused as Ask opens, from what the server knows without calling the model (B17): shown as a question's
  // pause is, until a question is asked, whose own outcome takes its place. The box stays open for a retry.
  const pausedOnOpen = useAiPause(visit)
  const [askedHere, setAskedHere] = useState(false)
  const pauseMessage = paused ?? (pausedOnOpen && !askedHere ? ASK_PAUSED[pausedOnOpen] : null)
  // A question too short to send keeps its message under the box until it is long enough, or until a question is sent.
  const [shortChecked, setShortChecked] = useState(false)
  const tooShort = shortChecked && draft.trim().length < QUESTION_MIN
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
  /** Scrolls the widget's box to `top`, smoothly unless the reader asked for reduced motion. */
  const scrollBoxTo = (box: HTMLElement, top: number, smooth: boolean) => {
    const animate = smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.clearTimeout(smoothEnds.current)
    smoothTo.current = animate ? Math.max(0, top) : null
    if (animate) smoothEnds.current = window.setTimeout(() => (smoothTo.current = null), 1000)
    box.scrollTo({ top: Math.max(0, top), behavior: animate ? 'smooth' : 'auto' })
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
    if (!last || !end) {
      scrollBoxTo(box, 0, false)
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
  // padding keeps a control brought into focus clear of it (WCAG 2.4.11). A passive effect: on the first opening the
  // widget's scroll box mounts with this chat and gets its ref only after the chat's layout effects have run.
  useEffect(() => {
    const box = scroller.current
    const form = formRef.current
    if (!box || !form) return
    const pad = () => (box.style.scrollPaddingBottom = `${form.offsetHeight + 12}px`)
    pad()
    const resized = new ResizeObserver(pad)
    resized.observe(form)
    return () => {
      resized.disconnect()
      box.style.scrollPaddingBottom = ''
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
  // above the change, and on nothing at the top or in Safari.
  const startersRef = useRef<HTMLDivElement>(null)
  // Passive, as the padding's: the scroll box's ref is set only after this chat's layout effects on the first opening.
  useEffect(() => {
    const starters = startersRef.current
    const box = scroller.current
    if (!chat || !starters || !box) return
    let last = starters.offsetHeight
    const settled = () => {
      smoothTo.current = null
    }
    box.addEventListener('scrollend', settled)
    const resized = new ResizeObserver(() => {
      const now = starters.offsetHeight
      const change = now - last
      last = now
      const first = listRef.current?.querySelector('article')
      // Only while the conversation showed: its first turn's top was above the box's bottom before the change.
      if (!change || !first || first.getBoundingClientRect().top - change >= box.getBoundingClientRect().bottom) return
      if (smoothTo.current !== null) {
        smoothTo.current += change
        box.scrollTo({ top: smoothTo.current, behavior: 'smooth' })
      } else box.scrollTop += change
    })
    resized.observe(starters)
    return () => {
      resized.disconnect()
      box.removeEventListener('scrollend', settled)
    }
  }, [chat, scroller])

  const ask = async (text: string) => {
    const question = text.trim()
    if (busy || question.length < QUESTION_MIN) return
    setShortChecked(false)
    setDraft(question)
    setBusy(true)
    setError(null)
    setPaused(null)
    setAskedHere(true)
    const sent = switches.current
    // The conversation this browser remembered as the question went, so an answer that arrives once the widget has gone
    // replaces only that, never a conversation opened since.
    const remembered = readConversation(key)
    try {
      const answer = await api<AnswerDto>('/ask', { body: conversationId ? { question, conversationId } : { question } })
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
      if (e instanceof ApiError && e.body.code === 'AI_UNAVAILABLE') setPaused(e.message)
      else setError(e instanceof ApiError ? e.message : 'The server could not be reached. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  /** Opens a conversation from a link, a notice or Your conversations; its stored turns load from the server. */
  const openConversation = (id: string) => {
    saveConversation(key, id)
    if (id === current.current) return
    switches.current += 1
    scrollFor.current = id
    setSuperseded(history.data)
    current.current = id
    setTurns([])
    setConversationId(id)
    setOpened(id)
    setLatestId(null)
    setError(null)
    setPaused(null)
  }

  /**
   * New conversation: an empty conversation. Nothing is lost, since the server keeps every conversation; the toast says
   * so, pointing to "Your conversations" only when that lists the earlier one (a conversation whose turns this role cannot
   * see is not listed, UX-22), and the question box takes focus.
   */
  const startEmpty = () => {
    const earlier = current.current
    const listed = !!earlier && !!conversations.data?.conversations.some((c) => c.id === earlier)
    switches.current += 1
    scrollFor.current = null
    current.current = null
    setTurns([])
    setConversationId(null)
    setOpened(null)
    setLatestId(null)
    setError(null)
    setPaused(null)
    saveConversation(key, null)
    setDraft('')
    setShortChecked(false)
    toast(listed ? 'New conversation started. Reopen the earlier one from Your conversations.' : 'New conversation started.')
    boxRef.current?.focus()
  }
  // Another conversation, or a new one, drops a flag's unsaved reason, so the widget asks first, as leaving the Ask page
  // did (UX-03); the question box itself is never unsaved input (D75).
  const startOver = () => {
    if (busy || !confirmWidgetDiscard()) return
    startEmpty()
  }

  // The conversation a link or address opened with is the one open here now, so Ask reopens it next time, after a reload
  // too, as the Ask page's address used to (UX-07). Once, as the conversation mounts with it.
  useEffect(() => {
    if (initialId && initialId === request?.conversation) saveConversation(key, initialId)
  }, [])

  // A link or address asked for a conversation or a question: open it (asking first about a typed flag reason), and type
  // the question in.
  const handled = useRef(request?.id ?? 0)
  useEffect(() => {
    if (!request || request.id === handled.current) return
    handled.current = request.id
    if (request.conversation && request.conversation !== current.current) {
      if (!confirmWidgetDiscard()) return
      openConversation(request.conversation)
    }
    if (request.draft !== null) {
      setDraft(request.draft.slice(0, QUESTION_MAX))
      setShortChecked(false)
    }
  }, [request])

  // Each opening of the widget is a visit, as each visit to the Ask page was: what the server holds now (reviewer
  // outcomes, new suggestions, the pause) loads again, and the last question's outcome is cleared.
  const seenVisit = useRef(visit)
  useEffect(() => {
    if (visit === seenVisit.current) return
    seenVisit.current = visit
    suggestions.reload()
    conversations.reload()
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
  }, [visit])

  // Ask is disabled only while the box is empty; a question of one or two characters is explained under the box, which
  // keeps focus (UX-06).
  const askDraft = () => {
    const length = draft.trim().length
    if (busy || !length) return
    if (length < QUESTION_MIN) {
      setShortChecked(true)
      focusAfterRender(() => boxRef.current)
      return
    }
    void ask(draft)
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
  const starters = (asChat: boolean) => (
    <>
      <Suggestions state={suggestions} asked={asked} onAsk={ask} busy={busy} chat={asChat} />
      <Conversations state={conversations} openId={conversationId} busy={busy} chat={asChat} showAll={showAllConversations} onShowAll={setShowAllConversations} />
    </>
  )
  return (
    // The expanded view reads title, conversation and question box, then suggested questions and earlier conversations, so
    // in a narrow view the box comes first and reading and Tab order follow the screen (R-06, R-13); on a wide one the grid
    // puts the title and, under it, the suggestions in the left column, staying in view while the conversation scrolls.
    // The chat views fill the window, so the box sits at its foot even before the first question (D168).
    <div
      className={cx(
        'mx-auto w-full max-w-page',
        chat
          ? cx('flex min-h-full flex-col', compact ? 'px-4 pt-5' : 'px-6 pt-6')
          : 'grid grid-cols-1 gap-10 px-6 pt-10 pb-10 @min-[64rem]/ask:grid-cols-[300px_minmax(0,1fr)] @min-[64rem]/ask:grid-rows-[auto_1fr] @min-[64rem]/ask:gap-y-8 @min-[80rem]/ask:px-0',
      )}
    >
      <div className={cx('min-w-0', chat ? (compact ? 'pb-5' : 'pb-6') : '@min-[64rem]/ask:col-start-1 @min-[64rem]/ask:row-start-1')}>
        {/* The widget's bar names Ask ("Ask ImpactLoop", the dialog's name), so the title starts here. */}
        <h1 className={cx('font-serif', chat ? 'text-lg leading-snug' : 'text-3xl leading-display @min-[40rem]/ask:text-4xl')}>Ask about your interventions</h1>
        {/* The widget's description too (aria-describedby), so a screen reader hears it, the request not to type names
            included, as focus enters Ask. */}
        <p id="ask-lede" className={chat ? 'mt-1 text-xs leading-normal text-ink-soft' : 'mt-3 text-lg font-light text-ink'}>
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
          <AgentBubble>
            <p className="max-w-2xl text-base leading-relaxed text-ink @max-[40rem]/ask:text-sm @max-[40rem]/ask:leading-normal">
              Hello {user.name.split(' ')[0]}. I can tell you whether a meaningful improvement followed an intervention, how complete it was,{' '}
              {user.screens.includes('summary') ? 'what has worked for similar teams, and summarize results for leaders' : 'and what has worked for similar teams'}. Fixed, tested
              rules produce every number and verdict; I explain them.
            </p>
          </AgentBubble>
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
          {thread.map((t) => (
            <article key={t.id} ref={t.id === latestId ? latestRef : undefined} className="space-y-4 @max-[40rem]/ask:space-y-3">
              <UserBubble text={t.question} />
              <AgentBubble>{t.retracted ? <RetractedNotice onAskAgain={() => void ask(t.question)} busy={busy} /> : <AnswerView answer={t} />}</AgentBubble>
            </article>
          ))}
          {pauseMessage && <PausedPanel message={pauseMessage} />}
          {error && <AskError message={error} />}
        </div>
        {phone && (
          <div className="-mx-6 mt-auto border-t-4 border-brand bg-canvas px-6 py-10 text-ink-soft">
            <FooterContent />
          </div>
        )}

        {/* In every view the box stays at the bottom while a long conversation scrolls above it, as in any chat; it still
            follows the conversation in the reading and Tab order. In the expanded view it is indented by the marker gutter,
            lining up with the conversation above it; in a chat it spans the window, at its foot from the first moment.
            Printed, it follows the conversation. */}
        <form
          ref={formRef}
          onSubmit={submit}
          className={cx('sticky bottom-0 z-10 border-t border-line bg-canvas print:static', chat ? cx('py-3', compact ? 'mt-auto -mx-4 px-4' : '-mx-6 px-6') : 'py-4 @min-[40rem]/ask:ml-11')}
        >
          <label htmlFor="ask-question" className="sr-only">
            Your question
          </label>
          {/* Gallup's field, with the focus ring drawn around the whole field instead of the bare textarea; its rule is red
              while the question is too short. */}
          <div className={cx(compact ? 'gap-2 px-3' : 'gap-3 px-4', 'flex items-end rounded-t-sm border-0 border-b-2 border-line-strong bg-surface transition-colors focus-within:border-focus has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-focus has-[textarea[aria-invalid=true]]:border-danger')}>
            <textarea
              id="ask-question"
              ref={boxRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              readOnly={busy}
              rows={1}
              maxLength={QUESTION_MAX}
              enterKeyHint="send"
              placeholder={awaitingClarification ? 'Answer the question above' : 'Ask about an intervention, a team, or the playbook'}
              aria-invalid={tooShort || undefined}
              aria-describedby={tooShort ? `${SHORT_ID} ask-hint` : 'ask-hint'}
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
                'flex shrink-0 items-center gap-1.5 rounded-sm border px-3 font-medium uppercase tracking-kicker transition-colors',
                compact ? 'mb-1 h-8 text-2xs' : chat ? 'mb-1 h-9 text-xs' : 'mb-1.5 h-9 text-xs',
                buttonColors('primary'),
                busy ? 'cursor-wait' : 'disabled:cursor-not-allowed disabled:border-disabled-fill disabled:bg-disabled-fill disabled:text-on-disabled',
              )}
            >
              {busy ? (
                <>
                  <Loader2 className={cx('animate-spin', compact ? 'h-3.5 w-3.5' : 'h-4 w-4')} aria-hidden /> Checking the data…
                </>
              ) : (
                <>
                  Ask
                </>
              )}
            </button>
          </div>
          <FieldError prefix="ask" field="question" message={tooShort ? `Ask a question of at least ${QUESTION_MIN} characters.` : null} alert />
          {/* A keyboard's instruction, so it follows the device (a computer), not the widget's width. */}
          <p id="ask-hint" className={cx('hidden text-xs text-muted sm:block', chat ? 'mt-1.5' : 'mt-2')}>
            Enter to ask · Shift+Enter for a new line
          </p>
        </form>
        <p className="sr-only" aria-live="polite">
          {busy ? 'Checking the data.' : latestId !== null ? 'Answer ready above the question box.' : ''}
        </p>
      </section>

      <div className={cx('min-w-0 @min-[64rem]/ask:sticky @min-[64rem]/ask:top-6 @min-[64rem]/ask:col-start-1 @min-[64rem]/ask:row-start-2 @min-[64rem]/ask:self-start', chat && 'hidden')}>
        {started && (
          <div className="mb-8 hidden @min-[64rem]/ask:block">
            <NewConversation onClick={startOver} busy={busy} />
          </div>
        )}
        {starters(false)}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- page-level states

/** New conversation: a secondary button, or in a chat a quiet text button, lined up with the title above it. */
function NewConversation({ onClick, busy, quiet = false }: { onClick: () => void; busy: boolean; quiet?: boolean }) {
  return (
    <Button variant={quiet ? 'ghost' : 'secondary'} size="sm" onClick={onClick} disabled={busy} className={quiet ? '-ml-3' : undefined}>
      <Plus className="h-4 w-4" aria-hidden /> New conversation
    </Button>
  )
}

function Suggestions({
  state,
  asked,
  onAsk,
  busy,
  chat,
}: {
  state: ReturnType<typeof useApi<{ suggestions: string[] }>>
  asked: Set<string>
  onAsk: (q: string) => void
  busy: boolean
  chat: boolean
}) {
  return (
    <section aria-label="Suggested questions">
      <h2 className={chat ? 'mb-2 font-sans text-xs font-semibold text-muted' : 'mb-3 font-serif text-xl font-semibold leading-tight text-ink'}>Suggested questions</h2>
      {state.error ? (
        <ErrorState error={state.error} onRetry={state.reload} />
      ) : state.loading && !state.data ? (
        <LoadingState label="Loading suggestions" className="py-3" />
      ) : !state.data?.suggestions.length ? (
        <EmptyState title="No suggestions yet" text="Suggestions come from your teams’ logged interventions. Type your own question in the question box, or log an intervention first." />
      ) : (
        <ol className="divide-y divide-line">
          {state.data.suggestions.map((q) => {
            // Questions already asked in this conversation stay marked, as in a chat history.
            const done = asked.has(q)
            return (
              <li key={q}>
                <button
                  type="button"
                  onClick={() => onAsk(q)}
                  disabled={busy}
                  className="flex w-full gap-3 pr-3 text-left text-sm leading-snug text-ink transition-colors not-disabled:hover:bg-surface not-disabled:active:bg-surface disabled:cursor-not-allowed disabled:text-on-disabled"
                >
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

/**
 * Earlier conversations, newest first, to reopen an answer later; the server lists only what the active role may see.
 * Each is a link to its address (/ask?c=), which the widget opens in place (D165); it opens in a new tab or another
 * browser too. While a question is being answered they wait, dimmed, as the buttons they replace did.
 */
function Conversations({
  state,
  openId,
  busy,
  chat,
  showAll,
  onShowAll,
}: {
  state: ReturnType<typeof useApi<ConversationsDto>>
  openId: string | null
  busy: boolean
  chat: boolean
  showAll: boolean
  onShowAll: (showAll: boolean) => void
}) {
  const all = state.data?.conversations ?? []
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
                <li key={c.id}>
                  <Link
                    to={`/ask?c=${c.id}`}
                    aria-current={current ? 'true' : undefined}
                    aria-disabled={busy || undefined}
                    onClick={(e) => {
                      if (busy) e.preventDefault()
                    }}
                    className={cx(
                      'block w-full border-l-3 p-3 text-left no-underline transition-colors hover:no-underline',
                      busy ? 'cursor-not-allowed opacity-50' : 'hover:bg-surface active:bg-surface',
                      current ? 'border-brand' : 'border-line',
                    )}
                  >
                    <span className={cx('line-clamp-2 break-words text-sm leading-snug text-ink', current && 'font-semibold')}>{c.title}</span>
                    <span className="mt-0.5 block text-xs text-muted">{plural(c.questions, 'question')}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
          {all.length > CONVERSATION_LIMIT && (
            <Button variant="ghost" size="sm" className="mt-1" onClick={() => onShowAll(!showAll)} aria-expanded={showAll}>
              {showAll ? 'Show fewer' : `Show ${all.length - CONVERSATION_LIMIT} more`}
              <ChevronDown className={showAll ? 'h-4 w-4 rotate-180' : 'h-4 w-4'} aria-hidden />
            </Button>
          )}
        </>
      )}
    </section>
  )
}

function PausedPanel({ message }: { message: string }) {
  // The server's message starts with "Ask is paused"; the heading already says so.
  const rest = message.replace(/^Ask is paused(?::|\s+because)?\s*/i, '')
  const detail = rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : 'The AI service is unavailable right now.'
  return (
    <div role="status" className="flex items-start gap-3 bg-surface p-4 @min-[40rem]/ask:p-5">
      <PauseCircle className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
      <div>
        <p className="text-sm font-semibold text-ink">Ask is paused</p>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          {detail}
          {/other screen/i.test(detail) ? '' : ' Every other screen still works.'}
        </p>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
          <TextLink to="/interventions">Go to interventions</TextLink>
          <TextLink to="/teams">Go to team results</TextLink>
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

function Collapsible({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <details className="group border-t border-line first:border-t-0">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3 text-sm font-semibold text-ink hover:text-brand-strong active:text-brand-strong [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="pb-4">{children}</div>
    </details>
  )
}

function RetractedNotice({ onAskAgain, busy }: { onAskAgain: () => void; busy: boolean }) {
  return (
    <div className="flex items-start gap-3 bg-surface p-4">
      <Undo2 className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
      <div>
        <p className="text-sm font-semibold text-ink">Retracted by a reviewer</p>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">A reviewer removed this answer after checking it, so it is no longer shown.</p>
        <Button variant="secondary" size="sm" className="mt-3" onClick={onAskAgain} disabled={busy}>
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
      {answer.restatement && <p className="break-words text-sm leading-snug text-muted @max-[40rem]/ask:text-xs @max-[40rem]/ask:leading-normal">{answer.restatement}</p>}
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
        </>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <div className="min-w-0 flex-1 @max-[40rem]/ask:basis-full">
          <RateFlag answerId={answer.id} rating={answer.rating} flagged={answer.flagged} review={answer.review} />
        </div>
        <Chip tone="neutral">Synthetic data</Chip>
      </div>
    </div>
  )
})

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

function AnswerContent({ answer }: { answer: AnswerDto }) {
  const verdicts = answer.verdicts ?? []
  const library = answer.library ?? []
  const verdictType = answer.answerType === 'verdict' || answer.answerType === 'completion'
  const single = verdictType && verdicts.length === 1
  const several = verdictType && verdicts.length > 1
  const clarify = answer.answerType === 'clarify'
  const showExplanation = !!answer.explanation && !single && !(clarify && answer.explanation === answer.clarifyingQuestion)
  return (
    <>
      {showExplanation && (
        <div>
          <p className="max-w-2xl break-words text-base leading-relaxed text-ink @max-[40rem]/ask:text-sm @max-[40rem]/ask:leading-normal">{wholeDates(answer.explanation ?? '')}</p>
          {several && <p className="mt-1 text-xs text-muted">{explanationSourceLabel(answer.explanationSource)}</p>}
        </div>
      )}
      {answer.clarifyingQuestion && (
        <div className="border-l-3 border-brand bg-brand-tint px-5 py-4 @max-[40rem]/ask:px-4 @max-[40rem]/ask:py-3">
          <p className="text-xs font-semibold text-muted">One question first</p>
          <p className="mt-1 font-serif text-xl font-semibold leading-snug text-ink @max-[40rem]/ask:text-lg">{answer.clarifyingQuestion}</p>
          <p className="mt-1 text-sm text-ink-soft">Type your answer in the question box below.</p>
        </div>
      )}
      {single && <VerdictBlock v={verdicts[0]} answer={answer} single />}
      {several && (
        <div className="space-y-8">
          {/* Teams are listed alphabetically, never ranked. */}
          {[...verdicts].sort((x, y) => x.teamName.localeCompare(y.teamName) || x.typeLabel.localeCompare(y.typeLabel)).map((v) => (
            <VerdictBlock key={v.interventionId} v={v} answer={answer} />
          ))}
        </div>
      )}
      {answer.trend && <TrendBlock trend={answer.trend} />}
      {answer.playbook && <PlaybookBlock pb={answer.playbook} focusChoice={answer.answerType === 'general'} />}
      {answer.summary && <SummaryBlock summary={answer.summary} />}
      {library.length > 0 && <LibraryBlock entries={library} />}
      {answer.decline && (
        // A rule-only note, so ImpactLoop's reply does not read like the asker's gray question.
        <div className="border-l-3 border-subtle py-1 pl-4 @min-[40rem]/ask:pl-5">
          <p className="text-base font-semibold text-ink @max-[40rem]/ask:text-sm">Why ImpactLoop does not answer this</p>
          <p className="mt-1 max-w-2xl text-base leading-relaxed text-ink @max-[40rem]/ask:text-sm @max-[40rem]/ask:leading-normal">{answer.decline.reason}</p>
          <p className="mt-3 text-base font-semibold text-ink @max-[40rem]/ask:text-sm">What you can ask instead</p>
          <p className="mt-1 max-w-2xl text-base leading-relaxed text-ink @max-[40rem]/ask:text-sm @max-[40rem]/ask:leading-normal">{answer.decline.alternative}</p>
        </div>
      )}
    </>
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

function VerdictBlock({ v, answer, single = false }: { v: AnswerVerdict; answer: AnswerDto; single?: boolean }) {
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

  return (
    <section aria-label={`${v.typeLabel} on ${v.teamName}`} className={cx('space-y-4', NARROW_RULE)}>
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
        <PrivacyPanel teamName={v.teamName} reason={v.assessment.missing[0]} />
      ) : (
        v.charts.length > 0 && (
          // Charts sit on open white, as on Gallup News, not in another box.
          <section>
            <ChartSwitcher charts={v.charts} teamName={v.teamName} />
          </section>
        )
      )}
      <NextStepCard a={a} />
      {details.length > 0 && (
        <div className="border-y border-line">
          {details.map((d) => (
            <Collapsible key={d.key} title={d.title}>
              {d.body}
            </Collapsible>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <TextLink to={`/interventions/${v.interventionId}`}>Open intervention</TextLink>
        {a.state === 'completion-unknown' && user.screens.includes('checkins') && <TextLink to={`/check-ins?intervention=${v.interventionId}`}>Record check-ins</TextLink>}
      </div>
    </section>
  )
}

/**
 * Privacy panel for a not-reportable result. The shared panel's wording assumes the team has fewer than
 * 4 members; when the server gives another privacy reason (too few survey responses), that reason is shown.
 */
function PrivacyPanel({ teamName, reason }: { teamName: string; reason?: string }) {
  if (!reason || /members/i.test(reason)) return <SuppressedPanel teamName={teamName} compact />
  return (
    <div className="flex items-start gap-3 bg-surface p-4">
      <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
      <div>
        <p className="text-sm font-semibold text-ink">Not reportable: below the privacy minimum</p>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">{reason} The team can still log interventions and record check-ins.</p>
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

function TrendBlock({ trend }: { trend: NonNullable<AnswerDto['trend']> }) {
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
        action={<TextLink to={`/teams/${trend.teamId}`}>Open team results</TextLink>}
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
      <TextLink to={`/teams/${trend.teamId}`} className="mt-3">
        Open team results
      </TextLink>
    </Card>
  )
}

function PlaybookBlock({ pb, focusChoice }: { pb: NonNullable<AnswerDto['playbook']>; focusChoice: boolean }) {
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
        <p className="mt-2 text-sm text-ink-soft">No intervention type has verdicts from at least {pb.minimumTeams} teams for this outcome yet.</p>
      )}
      <p className="mt-3 text-xs leading-relaxed text-muted">Cells with fewer than {pb.minimumTeams} teams are hidden. Unsuccessful results are included.</p>
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
        <TextLink to="/playbook">Open the playbook</TextLink>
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
      <TextLink to="/library">Open the library</TextLink>
    </div>
  )
}
