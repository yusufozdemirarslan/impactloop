import { useId, useRef } from 'react'
import { Copy } from 'lucide-react'
import { Button } from './primitives'
import { useToast } from './Toast'

/**
 * A note for the team built by code (E5), shown as text to read before it goes anywhere and copied with one tap.
 * ImpactLoop sends nothing (FR-03). Where the browser blocks the clipboard, the note is selected to copy by hand.
 */
export function CopyNote({ label, text }: { label: string; text: string }) {
  const toast = useToast()
  const box = useRef<HTMLTextAreaElement>(null)
  const id = useId()
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast('Copied.')
    } catch {
      box.current?.focus()
      box.current?.select()
      toast('The browser blocked copying, so the note is selected: copy it from there.', 'error')
    }
  }
  return (
    <div className="max-w-xl">
      <label htmlFor={id} className="block text-2xs font-semibold uppercase tracking-kicker text-ink-soft">
        {label}
      </label>
      <textarea
        id={id}
        ref={box}
        readOnly
        value={text}
        rows={5}
        className="mt-1 w-full rounded-t-sm border-0 border-b-2 border-line-strong bg-surface px-3 py-2 text-base leading-relaxed text-ink focus:border-focus sm:text-sm"
      />
      <Button variant="secondary" size="sm" onClick={() => void copy()} className="mt-2" aria-label={`Copy: ${label}`}>
        <Copy className="h-4 w-4" aria-hidden /> Copy
      </Button>
    </div>
  )
}
