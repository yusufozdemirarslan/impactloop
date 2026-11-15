// A form's problems, shown where they are (R-05, A11Y-07): each message sits under its field, the field is marked invalid
// and points at it, and the first problem takes focus. The Log form shows every problem at once (D41); the other forms
// show one field's message at a time, or one for the whole form, such as nothing to save.
import { useCallback, useEffect, useState, type Ref } from 'react'
import { AlertCircle } from 'lucide-react'
import { cx } from './primitives'

/** The id of a field's message: `<prefix>-error-<field>`, as the Log form's `log-error-teams`. */
export const fieldErrorId = (prefix: string, field: string) => `${prefix}-error-${field}`

/** Marks a field that has a problem and points it at the message under it; until then it is marked valid, so a browser never reads a native constraint (required, min, max) as an error before the form shows one. */
export const invalidProps = (prefix: string, field: string, message?: string | null) =>
  message ? { 'aria-invalid': true, 'aria-describedby': fieldErrorId(prefix, field) } : { 'aria-invalid': false }

/**
 * Points each control of a grouped field (an option, a team, the team search) at the field's message, so the control
 * that Save focuses reads it too; a radio or button cannot carry aria-invalid, which stays on the group.
 */
export const describedByProps = (prefix: string, field: string, message?: string | null) => (message ? { 'aria-describedby': fieldErrorId(prefix, field) } : {})

/**
 * A field's problem, under the field. Where the summary by Save reads the problems out (the Log form) it is not a live
 * region; a form that shows its problem only here makes it an alert, so it is read out even when the field already has
 * focus, as after Enter in it.
 */
export function FieldError({ prefix, field, message, alert = false }: { prefix: string; field: string; message?: string | null; alert?: boolean }) {
  if (!message) return null
  return (
    <p id={fieldErrorId(prefix, field)} role={alert ? 'alert' : undefined} className="mt-1.5 flex items-start gap-1.5 text-sm font-semibold text-danger">
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      {message}
    </p>
  )
}

/**
 * A problem no one field holds, by the form's buttons: nothing to save yet, or what the server said. It can take focus
 * (tabIndex -1), as after a save that failed while its button was busy.
 */
export function FormError({ message, id, className, ref }: { message?: string | null; id?: string; className?: string; ref?: Ref<HTMLParagraphElement> }) {
  if (!message) return null
  return (
    <p ref={ref} id={id} role="alert" tabIndex={-1} className={cx('flex items-start gap-2 border-l-3 border-danger px-3 py-2.5 text-sm text-danger', className)}>
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      {message}
    </p>
  )
}

/** Brings a field into view below the sticky header and moves focus to its control: `selector`, or else its first control. */
export function goToField(field: HTMLElement | null, selector?: string) {
  if (!field) return
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  field.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  ;((selector ? field.querySelector<HTMLElement>(selector) : null) ?? field.querySelector<HTMLElement>('input, select, textarea, button'))?.focus({ preventScroll: true })
}

/**
 * Moves focus once React has drawn the change that asked for it, so a field's message and aria-describedby are in place
 * when focus lands, and a screen reader reads them with the field. The finder runs then.
 */
export function useFocusAfterRender() {
  const [target, setTarget] = useState<{ find: () => HTMLElement | null | undefined } | null>(null)
  useEffect(() => {
    target?.find()?.focus()
  }, [target])
  return useCallback((find: () => HTMLElement | null | undefined) => setTarget({ find }), [])
}
