// P4 phase 2: Ctrl+K (Cmd+K on a Mac) opens a bar that goes to a page by the same fixed rules as Loopy's Go links
// (src/lib/commands.ts): no model call, nothing sent or stored, so it works while Ask is paused. For HR business partners
// and managers; it offers only screens the role may open, teams in its scope and entries in its own list, and the pages
// still check both. Nothing of it exists until the keys or the header's Go to a page button (OPEN_BAR, D193) open it.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import type { InterventionsDto } from '../../types'
import { useApi } from '../../lib/api'
import { BAR_KEY, BAR_TEXT, barEntry, barLinks, OPEN_BAR } from '../../lib/commands'
import { plural } from '../../lib/format'
import { useAskWidget } from '../ask/AskWidget'
import { FilterStatus } from '../ui/primitives'
import { useAuth } from './AuthContext'

const isBarKey = (e: KeyboardEvent) =>
  e.key.toLowerCase() === 'k' && !e.altKey && !e.shiftKey && (BAR_KEY === 'Cmd+K' ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)

export function CommandBar() {
  const { user } = useAuth()
  const covering = !!useAskWidget()?.covering
  // The page the bar was opened on: moving to another (Back, Alt+Left, a swipe) closes it.
  const { key } = useLocation()
  const [openOn, setOpenOn] = useState<string | null>(null)
  const may = user.role === 'hrbp' || user.role === 'manager'
  useEffect(() => {
    // While Loopy covers the page, its own links lead on, and the keys stay the browser's.
    if (!may || covering) return
    const open = () => setOpenOn(key)
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || !isBarKey(e)) return
      e.preventDefault()
      open()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener(OPEN_BAR, open)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(OPEN_BAR, open)
    }
  }, [may, covering, key])
  return openOn === key ? <Bar onClosed={() => setOpenOn(null)} /> : null
}

/** A modal dialog with the combobox pattern: the input keeps focus, the arrows move the highlighted choice. */
function Bar({ onClosed }: { onClosed: () => void }) {
  const { user, meta } = useAuth()
  const navigate = useNavigate()
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const [text, setText] = useState('')
  const [active, setActive] = useState(0)
  const [edits, setEdits] = useState(0)
  // The role's own entries, read once the words name one (S10-P4-3).
  const [wantEntries, setWantEntries] = useState(false)
  const list = useApi<InterventionsDto>(wantEntries ? '/interventions' : null, { recall: false })
  const links = barLinks(text, user.role, meta.teams, list.data?.interventions.map((x) => x.id))
  const current = links.length ? Math.min(active, links.length - 1) : -1
  const looking = !!barEntry(text) && !list.data && !list.error
  const option = (i: number) => `${id}-option-${i}`

  // showModal keeps focus in the bar and the page inert behind it; close() gives focus back where it was.
  useLayoutEffect(() => {
    const d = dialog.current
    if (!d) return
    if (!d.open) d.showModal()
    input.current?.focus()
    return () => d.close()
  }, [])
  // Closed first, so focus is back on the page before the next page takes it.
  const close = (to?: string) => {
    dialog.current?.close()
    onClosed()
    if (to) navigate(to)
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      // A press on the bar's own text keeps focus in it, so Escape is still the bar's.
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        // The key is the bar's: Loopy, open behind it, stays open (D165).
        e.preventDefault()
        close()
      }}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      // A press outside the bar (on the backdrop or beside it) closes it.
      onClick={(e) => e.target === e.currentTarget && close()}
      className="mt-24 w-full max-w-none bg-transparent px-4 outline-none"
    >
      <div className="mx-auto max-w-xl border border-line bg-canvas text-ink shadow-pop">
        <div className="p-4">
          <label id={`${id}-title`} htmlFor={`${id}-input`} className="text-2xs font-semibold uppercase tracking-kicker text-ink-soft">
            {BAR_TEXT.title}
          </label>
          <input
            ref={input}
            id={`${id}-input`}
            role="combobox"
            aria-expanded={links.length > 0}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={current >= 0 ? option(current) : undefined}
            aria-describedby={`${id}-hint`}
            value={text}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              const v = e.target.value
              setText(v)
              setActive(0)
              setEdits((n) => n + 1)
              if (barEntry(v)) setWantEntries(true)
            }}
            onKeyDown={(e) => {
              // Focus stays in the bar until Escape or a choice.
              if (e.key === 'Tab') e.preventDefault()
              else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && links.length) {
                e.preventDefault()
                setActive((current + (e.key === 'ArrowDown' ? 1 : links.length - 1)) % links.length)
              } else if (e.key === 'Enter' && current >= 0) {
                e.preventDefault()
                close(links[current].to)
              }
            }}
            className="mt-1.5 h-11 w-full rounded-t-sm border-0 border-b-2 border-line-strong bg-surface px-3 text-base text-ink transition-colors placeholder:text-muted focus:border-focus sm:h-10 sm:text-sm"
          />
          <p id={`${id}-hint`} className="mt-2 max-w-md text-pretty text-xs text-muted">
            {BAR_TEXT.hint}
          </p>
        </div>
        <ul id={`${id}-list`} role="listbox" aria-labelledby={`${id}-title`} hidden={!links.length} className="border-t border-line">
          {links.map((l, i) => (
            <li
              key={l.to}
              id={option(i)}
              role="option"
              aria-selected={i === current}
              onClick={() => close(l.to)}
              className="cursor-pointer border-l-3 border-transparent px-4 py-3 text-sm font-semibold not-aria-selected:hover:bg-surface not-aria-selected:active:bg-surface aria-selected:border-brand aria-selected:bg-brand-tint aria-selected:text-on-brand-tint forced-colors:aria-selected:border-[Highlight]"
            >
              {l.text}
            </li>
          ))}
        </ul>
        {!links.length && text.trim() && <p className="border-t border-line px-4 py-3 text-sm text-ink-soft">{looking ? BAR_TEXT.looking : BAR_TEXT.none}</p>}
        {/* A keyboard's instruction, so it follows the device (a computer), as the question box's does. */}
        <p className="hidden border-t border-line px-4 py-2 text-xs text-muted sm:block">{BAR_TEXT.keys}</p>
        <FilterStatus text={links.length ? `${plural(links.length, 'page')} to open` : BAR_TEXT.none} edits={edits} />
      </div>
    </dialog>
  )
}
