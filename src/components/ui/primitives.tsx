import { useEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from 'react'
import { Link } from 'react-router'
import { ChevronRight, EyeOff, Search } from 'lucide-react'
import { useShownChoice } from '../../lib/urlState'

export const cx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(' ')

export function Eyebrow({ children, className, tone = 'muted', id }: { children: ReactNode; className?: string; tone?: 'muted' | 'brand' | 'light'; id?: string }) {
  return (
    <p
      id={id}
      className={cx(
        'eyebrow',
        tone === 'brand' && '!text-brand-strong',
        tone === 'light' && '!text-on-dark-muted',
        className,
      )}
    >
      {children}
    </p>
  )
}

export function Card({ children, className, as: As = 'section' }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'article' }) {
  // Gallup's cards are square, with a thin rule and no shadow.
  return <As className={cx('border border-line bg-canvas', className)}>{children}</As>
}

export function CardHeader({ eyebrow, title, action, className }: { eyebrow?: ReactNode; title: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-line px-6 py-4', className)}>
      <div className="min-w-0">
        {/* A quiet line, not a kicker: Gallup puts no capitals above a section title. */}
        {eyebrow && <p className="mb-1 text-xs font-semibold text-muted">{eyebrow}</p>}
        <h2 className="text-balance font-serif text-xl leading-tight text-ink">{title}</h2>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'inverse'
const btnClasses: Record<BtnVariant, string> = {
  // Gallup's button shapes in the brand's action teal, in tracked capitals, each with one look on every screen that
  // changes only under the pointer and when pressed (D166): teal with a white label (4.9:1) that turns white with the
  // teal rule and a teal label (5.3:1), or white with a teal rule that takes the pale teal tint.
  // A press shows on touch screens, where hover never does. Hover and press leave disabled buttons alone: browsers match
  // :hover and :active on a disabled button too. A text button's press underlines it, as its hover does, since its tint
  // can match the panel it sits on.
  primary: 'border-brand bg-brand text-on-primary not-disabled:hover:bg-canvas not-disabled:hover:text-brand-strong not-disabled:active:bg-canvas not-disabled:active:text-brand-strong',
  secondary: 'border-brand bg-canvas text-ink not-disabled:hover:bg-brand-tint not-disabled:active:bg-brand-tint',
  ghost: 'border-transparent bg-transparent text-brand-strong underline-offset-4 not-disabled:hover:bg-brand-tint not-disabled:hover:underline not-disabled:active:bg-brand-tint not-disabled:active:underline',
  // On a navy band: white with the teal rule, taking the tint as the secondary does; its focus ring turns white, since
  // the focus blue is 2.2:1 on navy.
  inverse: 'border-brand bg-canvas text-ink not-disabled:hover:bg-brand-tint not-disabled:active:bg-brand-tint focus-visible:outline-focus-on-dark',
}

/**
 * A button's colors at rest, under the pointer and pressed, for a control that keeps its own size and type: the header's
 * Log shortcut, the role switch's Switch and Ask's button, so every solid teal button changes the same way (D166).
 */
export const buttonColors = (variant: BtnVariant) => btnClasses[variant]

/** A text action in sentence case (Sign out's look): teal, darker and underlined under the pointer and when pressed. */
export const TEXT_ACTION =
  'text-sm font-semibold text-brand-strong transition-colors not-disabled:hover:text-brand-hover not-disabled:hover:underline not-disabled:active:text-brand-hover not-disabled:active:underline'

/**
 * A chosen toggle (aria-pressed): the package's selected pair with an ink rule, so the choice shows by lightness as well as
 * by color (4.5:1 against an unchosen toggle's slate rule), and the rule turns teal under the pointer and when pressed.
 * Forced colors drop the fill and paint both rules alike, so there it takes the system's selected pair, Highlight with
 * HighlightText (a11y-1): with forced-color-adjust none, since Chromium otherwise paints Canvas behind the label; with the
 * rule's ! so the hover's teal rule never shows unforced; and with a CanvasText focus ring, the system's own pair for the
 * page the ring sits on.
 */
export const TOGGLE_ON =
  'border-ink bg-brand-tint text-on-brand-tint hover:border-on-brand-tint active:border-on-brand-tint forced-colors:forced-color-adjust-none forced-colors:border-[Highlight]! forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:outline-[CanvasText]'

/** A disabled button in the package's disabled pair (3.75:1), as the package's own button example draws it, instead of
 *  a fade; a text (ghost) button keeps no fill. Buttons only: a link drawn as a button is never disabled. */
const DISABLED_BUTTON = 'disabled:border-disabled-fill disabled:bg-disabled-fill disabled:text-on-disabled'
const btnDisabled: Record<BtnVariant, string> = {
  primary: DISABLED_BUTTON,
  secondary: DISABLED_BUTTON,
  ghost: 'disabled:bg-transparent disabled:text-on-disabled',
  inverse: DISABLED_BUTTON,
}

const BTN_SIZES = { sm: 'h-8 px-3 text-2xs', md: 'h-10 px-4 text-xs', lg: 'h-12 px-6 text-sm' } as const

/** A link drawn as a button: ButtonLink, and plain <a> elements such as a download. */
export const linkButtonClass = (variant: BtnVariant = 'primary', size: keyof typeof BTN_SIZES = 'md') =>
  cx('inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-sm border font-medium uppercase tracking-kicker no-underline transition-colors hover:no-underline', BTN_SIZES[size], btnClasses[variant])

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' | 'lg'; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button
      type="button"
      {...rest}
      className={cx(
        'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-sm border font-medium uppercase tracking-kicker transition-colors disabled:cursor-not-allowed',
        BTN_SIZES[size],
        btnClasses[variant],
        btnDisabled[variant],
        className,
      )}
    >
      {children}
    </button>
  )
}

export function ButtonLink({ to, variant = 'primary', size = 'md', children, className }: { to: string; variant?: BtnVariant; size?: 'sm' | 'md' | 'lg'; children: ReactNode; className?: string }) {
  return (
    <Link
      to={to}
      className={cx(linkButtonClass(variant, size), className)}
    >
      {children}
    </Link>
  )
}

/** A text link's look (the landing page's copies keep to it, tests/unit/landing.test.ts): darker teal under the pointer and
 *  when pressed, with base.css's underline, as every text action (D166). */
export const TEXT_LINK = 'inline-block py-0.5 text-sm font-semibold text-brand-strong transition-colors hover:text-brand-hover active:text-brand-hover'

/** A text link; state is router state for the next page, which stays out of the address (as Log links pass an "Other" name). */
export function TextLink({ to, state, children, className, onClick }: { to: string; state?: unknown; children: ReactNode; className?: string; onClick?: () => void }) {
  // Inline, not flex: when a label wraps, the chevron follows its last word at full size. A word joiner and nowrap keep it
  // on that word's line (a line may otherwise break before an inline icon).
  return (
    <Link to={to} state={state} onClick={onClick} className={cx(TEXT_LINK, className)}>
      {children}
      <span aria-hidden className="whitespace-nowrap">
        {'\u2060'}
        <ChevronRight className="ml-0.5 inline-block h-4 w-4 align-[-3px]" />
      </span>
    </Link>
  )
}

export type ChipTone = 'neutral' | 'brand' | 'danger' | 'caution' | 'info' | 'outline' | 'dark'
const chipTones: Record<ChipTone, string> = {
  neutral: 'bg-surface text-ink-soft border-transparent',
  brand: 'bg-brand-tint text-on-brand-tint border-transparent',
  danger: 'bg-danger-tint text-danger border-transparent',
  caution: 'bg-caution-tint text-caution border-transparent',
  info: 'bg-info-tint text-info border-transparent',
  outline: 'bg-canvas text-ink-soft border-line-strong',
  dark: 'bg-ink text-on-dark border-transparent',
}

export function Chip({ tone = 'neutral', children, className, icon }: { tone?: ChipTone; children: ReactNode; className?: string; icon?: ReactNode }) {
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-sm border px-2 py-0.5 text-xs font-semibold leading-5', chipTones[tone], className)}>
      {icon}
      {children}
    </span>
  )
}

/**
 * The side column beside a page's main column, one width on every screen that has one (320 px from lg, 380 px from xl),
 * so its left edge stays put from screen to screen. Playbook's, which holds a chart, and Check-ins' History column (400 px,
 * from xl) are their own, and Menu's starts at xl, since its options table needs the full width at 1024.
 */
export const RAIL_GRID = 'lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_380px]'

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow: string; title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-6 pb-8 pt-10">
      <div className="max-w-3xl">
        <Eyebrow tone="brand" className="mb-2">
          {eyebrow}
        </Eyebrow>
        <h1 className="font-serif text-3xl leading-display sm:text-4xl">{title}</h1>
        {/* About 75 characters a line at 18 px, under the title's wider measure. Balanced from 640 px, where a lede runs
            about two lines; a phone's three to five lines keep text-pretty, as balancing them only makes the edge ragged. */}
        {description && <p className="mt-3 max-w-2xl text-pretty text-lg font-light text-ink sm:text-balance">{description}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-3 max-sm:w-full">{actions}</div>}
    </header>
  )
}

export function StatTile({ label, value, sub, link, linkText, compact = false }: { label: string; value: ReactNode; sub: ReactNode; link?: string; linkText?: string; compact?: boolean }) {
  return (
    // A compact tile sits in a row of three on every screen, its label, figure and caption on the row's shared lines
    // (a subgrid of three rows), so the figures line up when one label wraps.
    <div className={cx('border-t-3 border-ink pt-4', compact ? 'row-span-3 grid grid-rows-subgrid content-start' : 'flex flex-col')}>
      <Eyebrow className={compact ? 'text-balance' : undefined}>{label}</Eyebrow>
      {/* Gallup's key-number treatment: the serif figure on a pale teal highlight. A compact tile, three to a row on a
          phone (a leader's unit figures), takes the page title's size there and the display size from 640 px. */}
      <p className={cx('tabular mt-2 w-fit highlight font-serif font-semibold leading-none text-ink', compact ? 'text-3xl sm:text-5xl' : 'text-5xl')}>{value}</p>
      <p className={cx('my-2 text-sm leading-snug text-ink-soft', compact ? 'text-balance' : 'text-pretty')}>{sub}</p>
      {link && linkText && (
        <TextLink to={link} className="mt-auto self-start">
          {linkText}
        </TextLink>
      )}
    </div>
  )
}

/** The id of the tab that shows a panel's content for one value (ids hold no spaces). */
export const tabId = (panelId: string, value: string) => `${panelId}-tab-${value.replace(/\s+/g, '-')}`

/**
 * Makes an element the panel a Tabs list controls, named by the chosen tab (R-17); nothing while no tab list shows. It
 * gets no tab stop of its own: WAI-ARIA suggests one, WCAG does not ask for it, and it would add a focus ring (A11Y-11).
 */
export const tabPanelProps = (panelId: string, value: string, shown = true): { role?: string; id?: string; 'aria-labelledby'?: string } =>
  shown ? { role: 'tabpanel', id: panelId, 'aria-labelledby': tabId(panelId, value) } : {}

/** How far an edge fade reaches: wider than the 24 px gap between tabs, so it always reaches a tab, never only empty space. */
const FADE = 40

/** How far the global focus ring reaches outside a control: its 2 px offset and its 2 px width (global.css). */
const RING = 4

/**
 * The mask that fades a sideways-scrolling box at each edge it can still scroll toward (`start`, `end`), using only
 * transparency. A column pinned at an edge (`pinned`, its width in px) stays whole: the fade falls just inside it, so
 * what scrolls under the column fades out against its hairline. `reach` is how far the fade goes in from the edge.
 */
function edgeFade(start: boolean, end: boolean, pinned = { start: 0, end: 0 }, reach = FADE): CSSProperties | undefined {
  if (!start && !end) return undefined
  const from = !start ? 'black' : pinned.start ? `black ${pinned.start}px, transparent ${pinned.start}px, black ${pinned.start + reach}px` : `transparent, black ${reach}px`
  const to = !end ? 'black' : pinned.end ? `black calc(100% - ${pinned.end + reach}px), transparent calc(100% - ${pinned.end}px), black calc(100% - ${pinned.end}px)` : `black calc(100% - ${reach}px), transparent`
  const mask = `linear-gradient(to right, ${from}, ${to})`
  return { maskImage: mask, WebkitMaskImage: mask }
}

/** Whether a box can still scroll toward its start and its end. */
const scrollEdges = (el: HTMLElement) => ({ start: el.scrollLeft > 1, end: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 })

/**
 * Scrolls a row so a link or tab in it shows its whole ring (E1): the fade's width and the ring's reach inside the nearer
 * edge, or to the row's end, where nothing fades; one too wide for the space between the fades just inside the edge.
 * Where the row's first column is pinned (`pin`, its width in px; that edge never fades), the item clears the pin
 * instead and never scrolls under it, and a focused link in the pinned column itself never moves the table.
 */
function bringClear(row: HTMLElement, item: Element, pin?: number) {
  const edges = row.getBoundingClientRect()
  const at = item.getBoundingClientRect()
  if (pin !== undefined) {
    if (pinnedWidth(item.closest('th, td'))) return
    const left = edges.left + pin
    const margin = at.width + 2 * RING <= edges.right - left - FADE ? FADE : 0
    const start = at.left - RING - left
    const end = edges.right - at.right - RING - margin
    if (start < 0) row.scrollLeft += start
    // One wider than the room left beside the pin starts at the pin's edge.
    else if (end < 0) row.scrollLeft += Math.min(-end, start)
    return
  }
  const margin = at.width + 2 * RING <= edges.width - 2 * FADE ? FADE : 0
  const start = at.left - RING - edges.left - margin
  const end = edges.right - at.right - RING - margin
  if (start < 0) row.scrollLeft += start
  else if (end < 0) row.scrollLeft -= end
}

/**
 * Fades a sideways-scrolling row at each edge it can still scroll toward, so items out of view show they are there.
 * A link or tab that takes keyboard focus keeps its whole ring (E1): the browsers leave one that already shows, even in
 * part, where it is, under the fade or past the edge, so the row brings it clear (`bringClear`), and while one has focus
 * no fade reaches its ring. `ends` is 'end' where the start edge never fades, as for a table whose first column is
 * pinned, so the fade shows only where columns wait to the right; 'both', the default, fades either edge. `reach` narrows
 * the fade where text kept in view ends at the edge (a cell's padding). Returns the style and a function to re-check
 * after the content changes.
 */
export function useEdgeFade(ref: { current: HTMLElement | null }, ends: 'both' | 'end' = 'both', reach = FADE): [CSSProperties | undefined, () => void] {
  const [edges, setEdges] = useState({ start: false, end: false })
  const update = useRef(() => {
    const el = ref.current
    if (!el) return
    let { start, end } = scrollEdges(el)
    if (ends === 'end') start = false
    // No fade reaches the ring of a link or tab with keyboard focus.
    const focused = el.querySelector(':focus-visible')
    if (focused && focused === document.activeElement) {
      const row = el.getBoundingClientRect()
      const at = focused.getBoundingClientRect()
      if (at.left - RING - row.left < FADE) start = false
      if (row.right - at.right - RING < FADE) end = false
    }
    setEdges((e) => (e.start === start && e.end === end ? e : { start, end }))
  }).current
  useEffect(() => {
    const el = ref.current
    if (!el) return
    // Only keyboard focus scrolls the row: a pointer's focus leaves it where it is, so a click lands on what it aimed at.
    const reveal = (e: FocusEvent) => {
      const item = e.target as HTMLElement
      if (item !== el && item.matches(':focus-visible')) bringClear(el, item, ends === 'end' ? pinnedWidth(el.querySelector('tr')?.firstElementChild) : undefined)
      update()
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    el.addEventListener('focusin', reveal)
    el.addEventListener('focusout', update)
    const resized = new ResizeObserver(update)
    resized.observe(el)
    return () => {
      el.removeEventListener('scroll', update)
      el.removeEventListener('focusin', reveal)
      el.removeEventListener('focusout', update)
      resized.disconnect()
    }
  }, [ref, update])
  return [edgeFade(edges.start, edges.end, undefined, reach), update]
}

/** The width of a table cell that stays pinned while its table scrolls (a sticky first or last column), else 0. */
const pinnedWidth = (cell: Element | null | undefined) => (cell && getComputedStyle(cell).position === 'sticky' ? Math.round(cell.getBoundingClientRect().width) : 0)

/**
 * The box a wide table scrolls sideways in. While the table is wider than the box (on a phone), the box is a region named
 * `label` with a tab stop of its own, so a keyboard reaches the columns out of view and scrolls them with the arrow keys
 * (WCAG 2.1.1, A11Y-04), and its edges fade where columns wait out of view, as the tab rows do, so a column cut at the
 * edge reads as one that scrolls (E2E-09); a pinned column stays whole, with the fade just inside it. Where the table
 * fits, as on a computer, it is a plain box and adds no tab stop. The focus ring is drawn inside its edge, which can be
 * the screen's, by a frame around the box, above it: the fade would fade a ring the box drew itself, and the pinned
 * columns would cover it (OBS-1). The frame takes `frame`, the classes that place the region (its margins); `className`
 * is the box's own. Print lays out a page without running script, so the fade the screen last showed is dropped there.
 * `fade` is off while the table holds a row kept in view as the table scrolls, such as the Menu's option editor, which
 * the fade would otherwise cross.
 */
export function ScrollRegion({ label, className, frame, fade = true, children }: { label: string; className?: string; frame?: string; fade?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ scrolls: false, start: false, end: false, pinStart: 0, pinEnd: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const scrolls = el.scrollWidth > el.clientWidth + 1
      const edges = scrollEdges(el)
      // A table's columns share their widths, so its first row shows which column, if any, is pinned at each edge.
      const row = scrolls ? el.querySelector('tr') : null
      const next = { scrolls, start: scrolls && edges.start, end: scrolls && edges.end, pinStart: pinnedWidth(row?.firstElementChild), pinEnd: pinnedWidth(row?.lastElementChild) }
      setView((v) => (v.scrolls === next.scrolls && v.start === next.start && v.end === next.end && v.pinStart === next.pinStart && v.pinEnd === next.pinEnd ? v : next))
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    // The box follows the window; the table can also widen or narrow on its own, as its rows or an editor in them change.
    const resized = new ResizeObserver(update)
    resized.observe(el)
    if (el.firstElementChild) resized.observe(el.firstElementChild)
    return () => {
      el.removeEventListener('scroll', update)
      resized.disconnect()
    }
  }, [])
  return (
    // The ring is the global focus ring's 2 px of the focus blue, shown whenever the box itself has keyboard focus, never
    // while a control in the table has it: as a tab stop, and as a box a pixel too narrow to be one, which Chromium's and
    // Firefox's Tab still reach, since it scrolls. The frame keeps it above the pinned columns.
    <div className={cx('relative isolate after:pointer-events-none after:absolute after:inset-0 after:z-10 after:hidden after:outline-2 after:-outline-offset-2 after:outline-focus has-[>:focus-visible]:after:block', frame)}>
      <div
        ref={ref}
        tabIndex={view.scrolls ? 0 : undefined}
        role={view.scrolls ? 'region' : undefined}
        aria-label={view.scrolls ? label : undefined}
        style={fade ? edgeFade(view.start, view.end, { start: view.pinStart, end: view.pinEnd }) : undefined}
        className={cx('overflow-x-auto focus-visible:outline-none print:mask-none!', className)}
      >
        {children}
      </div>
    </div>
  )
}

/** A control that focus can move to: a ref, or a function that finds it at that moment (a row's button, a field by id). */
export type FocusTarget = RefObject<HTMLElement | null> | (() => HTMLElement | null | undefined)

const targetOf = (target?: FocusTarget) => (typeof target === 'function' ? target() : target?.current) ?? null

/**
 * Moves focus to a control, or to the heading or message that takes the place of one. A heading or message, which
 * cannot take focus itself, holds a tabindex only while it has focus, so Tab moves on from it and never stops on it
 * again. The tabindex is 0, not -1: Chromium sends Tab from a focused element outside the Tab order that ends an open
 * <details> back to the first control inside it instead of on past it (Log's fill note, D125).
 */
export function moveFocus(el: HTMLElement | null | undefined) {
  if (!el) return
  if (el.tabIndex < 0 && !el.hasAttribute('tabindex')) {
    el.setAttribute('tabindex', '0')
    el.addEventListener('blur', () => el.removeAttribute('tabindex'), { once: true })
  }
  el.focus()
}

/**
 * Keeps keyboard focus with a panel that a control opens, so it never falls to the page when that control hides or
 * disables itself (A11Y-01), as the reviewer modes and "Other" entries do. When `open` turns true, focus moves to `onOpen`
 * (the panel's confirm button or first field; a form that mounts with the panel may focus its own first field instead).
 * When it turns false, focus goes back to `onClose`, the control that opened the panel, or to `fallback` once that control
 * is gone, as after a success that removes it. When `busy` ends with the panel still open (a failed save), it goes back to
 * `onFail`, by default `onOpen`. Only focus that fell to the page, or that still sits on the control that opened the
 * panel (a disabled button keeps it until the next frame), moves: focus the reader has put elsewhere stays there. A
 * target can be a heading or message that replaces the control, such as what a save says (moveFocus).
 */
export function useFocusHandoff(
  open: boolean,
  { onOpen, onClose, fallback, busy = false, onFail = onOpen }: { onOpen?: FocusTarget; onClose?: FocusTarget; fallback?: FocusTarget; busy?: boolean; onFail?: FocusTarget },
) {
  const last = useRef({ open, busy })
  useEffect(() => {
    const was = last.current
    last.current = { open, busy }
    const active = document.activeElement
    const fell = !active || active === document.body
    if (open && !was.open) {
      if (fell || active === targetOf(onClose)) moveFocus(targetOf(onOpen))
    } else if (!open && was.open) {
      if (fell) moveFocus(targetOf(onClose) ?? targetOf(fallback))
    } else if (open && was.busy && !busy && fell) moveFocus(targetOf(onFail))
    // The targets are refs or finders, read when focus moves.
  }, [open, busy])
}

/** Where each key moves from a tab; the arrows wrap around. */
const TAB_KEYS: Record<string, (from: number, last: number) => number> = {
  ArrowRight: (from, last) => (from === last ? 0 : from + 1),
  ArrowLeft: (from, last) => (from === 0 ? last : from - 1),
  Home: () => 0,
  End: (_, last) => last,
}

/**
 * WAI-ARIA tabs (R-17): the chosen tab is the list's one tab stop; Left and Right (wrapping), Home and End move to
 * another tab and choose it. With panelId, every tab controls the panel marked with tabPanelProps. The tabs stay on one
 * line over the rule; where they do not fit (phones) the list scrolls sideways like the main navigation, keeping the
 * chosen tab in view, and its 4 px inner margin keeps focus outlines whole. Firefox's Tab also stops on a list that
 * scrolls: its ring is drawn inside that margin, and the fade, which would hide it, steps aside meanwhile (E1).
 */
export function Tabs<T extends string>({ value, onChange, options, label, panelId }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; label: string; panelId?: string }) {
  const listRef = useRef<HTMLDivElement>(null)
  const chosen = Math.max(0, options.findIndex((o) => o.value === value))
  const [fade, updateFade] = useEdgeFade(listRef)
  const widths = options.map((o) => `${o.label}${o.count ?? ''}`).join('|')
  // Only the list moves, never the page, and only when another tab is chosen: a count changing keeps the reader's scroll.
  // A tab kept in the address is drawn as chosen a moment after its key, so focus may already be on another tab, which
  // stays clear of the fade (E1).
  useEffect(() => {
    const list = listRef.current
    const tab = list?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (list && tab && list.scrollWidth > list.clientWidth) list.scrollLeft = tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2
    const focused = list?.querySelector(':focus-visible')
    if (list && focused) bringClear(list, focused)
    updateFade()
  }, [value, updateFade])
  useEffect(updateFade, [widths, updateFade])
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = TAB_KEYS[e.key]
    // Keys pressed with Alt, Ctrl or Cmd stay with the browser, so Alt+Left still goes back.
    if (!move || e.altKey || e.ctrlKey || e.metaKey) return
    const tabs = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    const from = tabs.indexOf(e.target as HTMLButtonElement)
    if (from < 0) return
    const to = move(from, tabs.length - 1)
    e.preventDefault()
    tabs[to].focus()
    // The focused tab is chosen even when it is the one drawn as chosen: a tab kept in the address is drawn a moment
    // after the address changes, so until then `value` can still be the tab chosen before the last key (UX-07). Choosing
    // the tab already chosen changes nothing, as with a click.
    onChange(options[to].value)
  }
  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      style={fade}
      className="relative -m-1 flex gap-6 overflow-x-auto bg-[image:linear-gradient(var(--color-line),var(--color-line))] bg-[length:100%_1px] bg-bottom bg-no-repeat bg-origin-content bg-clip-content p-1 [scrollbar-width:none] focus-visible:-outline-offset-2 focus-visible:mask-none!"
    >
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          id={panelId ? tabId(panelId, o.value) : undefined}
          aria-selected={value === o.value}
          aria-controls={panelId}
          tabIndex={i === chosen ? 0 : -1}
          onClick={() => onChange(o.value)}
          className={cx(
            'shrink-0 whitespace-nowrap border-b-3 pb-3 pt-1 text-sm font-semibold transition-colors',
            // Forced colors paint a transparent rule and both text colors alike, so there the chosen tab's rule takes the
            // system's Highlight and the others' the page's Canvas (a11y-1).
            value === o.value ? 'border-brand text-ink forced-colors:border-[Highlight]' : 'border-transparent text-muted hover:text-ink active:text-ink forced-colors:border-[Canvas]',
          )}
        >
          {o.label}
          {/* A hidden space sets the count apart, so the tab (and the panel it names) reads "With a verdict 53", not
              "With a verdict53"; the margin keeps the look (A11Y-11). */}
          {o.count !== undefined && (
            <span className="tabular ml-1.5 font-normal text-muted">
              <span className="sr-only">{' '}</span>
              {o.count}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}

/**
 * A labeled select; with autoFocus it takes focus when it appears, as the first field of a panel that has just opened.
 * `inAddress` marks one whose value is kept in the address: a choice shows at once, before the router draws the address
 * it wrote (N2, useShownChoice).
 */
export function Select({
  label,
  value,
  onChange,
  options,
  className,
  autoFocus,
  inAddress = false,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
  className?: string
  autoFocus?: boolean
  inAddress?: boolean
}) {
  const [chosen, choose] = useShownChoice(value, options.map((o) => o.value))
  return (
    <label className={cx('flex flex-col gap-1.5 text-2xs font-semibold uppercase tracking-kicker text-ink-soft', className)}>
      {label}
      <select
        value={inAddress ? chosen : value}
        autoFocus={autoFocus}
        onChange={(e) => {
          if (inAddress) choose(e.target.value)
          onChange(e.target.value)
        }}
        className="h-11 rounded-t-sm border-0 border-b-2 border-line-strong bg-surface px-3 text-base font-normal normal-case tracking-normal text-ink transition-colors focus:border-focus sm:h-10 sm:text-sm"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}

/**
 * A labeled search box styled like Select; phones get 16 px text so the browser does not zoom in. It searches names, so
 * the browser neither offers earlier entries nor marks them as misspelled (UX-19). onBlur runs as it loses focus, as it
 * does when the reader follows a link (a search kept in the address writes it then, UX-07).
 */
export function SearchField({
  label,
  value,
  onChange,
  onBlur,
  placeholder,
  className,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  onBlur?: () => void
  placeholder?: string
  className?: string
}) {
  return (
    <label className={cx('flex flex-col gap-1.5 text-2xs font-semibold uppercase tracking-kicker text-ink-soft', className)}>
      {label}
      <span className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
        <input
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          placeholder={placeholder}
          className="h-11 w-full rounded-t-sm border-0 border-b-2 border-line-strong bg-surface pl-9 pr-3 text-base font-normal normal-case tracking-normal text-ink transition-colors placeholder:text-muted focus:border-focus sm:h-10 sm:text-sm"
        />
      </span>
    </label>
  )
}

/**
 * A filtered list's status line, for screen readers only (WCAG 4.1.3). It stays empty until the reader changes a filter
 * or the search (`edits` counts those changes), then reads `text` once 500 ms pass without another change, so a search
 * is read out when typing pauses. A list that changes with Back or Forward is not read out: the line empties instead of
 * keeping a count that no longer holds.
 */
export function FilterStatus({ text, edits }: { text: string; edits: number }) {
  const [said, setSaid] = useState('')
  const latest = useRef(text)
  const waiting = useRef(false)
  useEffect(() => {
    latest.current = text
    if (!waiting.current) setSaid('')
  }, [text])
  useEffect(() => {
    if (!edits) return
    // Emptied first, so the same count read again after another change is still announced.
    waiting.current = true
    setSaid('')
    const timer = window.setTimeout(() => {
      waiting.current = false
      setSaid(latest.current)
    }, 500)
    return () => window.clearTimeout(timer)
  }, [edits])
  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      {said}
    </div>
  )
}

export function SuppressedPanel({ teamName, compact = false }: { teamName: string; compact?: boolean }) {
  return (
    // Gallup's quiet note: a gray band with one muted icon.
    <div className={cx('flex items-start gap-3 bg-surface', compact ? 'p-4' : 'p-6')}>
      <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
      <div className="min-w-0 break-words">
        <p className="text-balance text-sm font-semibold text-ink">Not reportable: below the privacy minimum</p>
        <p className="mt-1 max-w-xl text-pretty text-sm leading-relaxed text-ink-soft">
          {teamName} has fewer than 4 members, so its survey results, outcomes, and response rate are excluded from every view and calculation, including totals.
          The team can still log interventions and record check-ins.
        </p>
      </div>
    </div>
  )
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm text-ink">{children}</dd>
    </div>
  )
}

export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('mx-auto w-full max-w-page px-6 xl:px-0', className)}>{children}</div>
}
