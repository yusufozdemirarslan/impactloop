// Dates in server-written text stay whole on narrow phones (CNT-16, UX-15): each date, short or long, sits in a span that
// keeps it on one line, and the text itself, which assistive technology reads, is unchanged.
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { formatDate, formatShortDate } from '../../shared/dates'
import { wholeDates } from '../../src/lib/wholeDates'

const html = (text: string) => renderToStaticMarkup(createElement(Fragment, null, wholeDates(text)))
const textOf = (markup: string) => markup.replace(/<[^>]+>/g, '')

describe('wholeDates', () => {
  it('keeps each date whole, short or long, as shared/dates.ts writes them', () => {
    const notice = `Coaching on Mortgage Servicing, started ${formatShortDate('2026-07-13')}. Completion stays unknown until it is recorded.`
    expect(html(notice)).toBe('Coaching on Mortgage Servicing, started <span class="whitespace-nowrap">Jul 13, 2026</span>. Completion stays unknown until it is recorded.')
    const work = `Coaching (IL-0998) from ${formatDate('2026-03-02')}; Recognition routine (IL-1001) from ${formatDate('2026-09-07')}`
    expect(html(work)).toBe('Coaching (IL-0998) from <span class="whitespace-nowrap">March 2, 2026</span>; Recognition routine (IL-1001) from <span class="whitespace-nowrap">September 7, 2026</span>')
    expect(html(`${formatDate('2026-06-15')} is the stop date.`)).toBe('<span class="whitespace-nowrap">June 15, 2026</span> is the stop date.')
  })

  it('changes no text, and leaves text without a full date as it is', () => {
    const reason = `The team stopped this intervention on ${formatDate('2026-06-15')}.`
    expect(textOf(html(reason))).toBe(reason)
    for (const plain of ['The evidence minimum is not met yet.', "Q3 '26 vs Q3 '25", 'Started in May.', '']) expect(wholeDates(plain)).toBe(plain)
  })
})
