// Dates in words, on the app's clock (F15): the phrases a logging sentence can hold, each read as one date, both readings
// of an unclear one, or none. The seeded app date, October 26, 2026, is a Monday.
import { describe, expect, it } from 'vitest'
import { datePhrasesIn, formatLongDate, resolveRelativeDate } from '../../shared/dates'

const MONDAY = '2026-10-26'
const WEDNESDAY = '2026-10-28'
const SUNDAY = '2026-11-01'
const read = (phrase: string, today = MONDAY) => resolveRelativeDate(phrase, today)

describe('resolveRelativeDate', () => {
  it('reads today, tomorrow and yesterday', () => {
    expect(read('today')).toEqual([MONDAY])
    expect(read('Tomorrow')).toEqual(['2026-10-27'])
    expect(read('yesterday')).toEqual(['2026-10-25'])
  })

  it('"next Monday" said on a Monday is the Monday of next week, never today', () => {
    expect(read('next Monday')).toEqual(['2026-11-02'])
    expect(read('next Monday', SUNDAY)).toEqual(['2026-11-02'])
    expect(read('next Monday', WEDNESDAY)).toEqual(['2026-11-02'])
  })

  it('gives both readings of "next Friday" while that Friday is still ahead this week', () => {
    expect(read('next Friday')).toEqual(['2026-10-30', '2026-11-06'])
    expect(read('next Tuesday', WEDNESDAY)).toEqual(['2026-11-03'])
  })

  it('reads a weekday alone as the next one, and today\'s own weekday as today or a week on', () => {
    expect(read('Monday')).toEqual([MONDAY, '2026-11-02'])
    expect(read('from Monday')).toEqual([MONDAY, '2026-11-02'])
    expect(read('on Wednesday')).toEqual([WEDNESDAY])
    expect(read('starting Friday', WEDNESDAY)).toEqual(['2026-10-30'])
    expect(read('Monday', WEDNESDAY)).toEqual(['2026-11-02'])
  })

  it('reads this, last and since against the Monday-to-Sunday week', () => {
    expect(read('this Friday')).toEqual(['2026-10-30'])
    expect(read('this Monday', WEDNESDAY)).toEqual([MONDAY])
    expect(read('last Monday')).toEqual(['2026-10-19'])
    expect(read('last Friday')).toEqual(['2026-10-23'])
    expect(read('since Monday')).toEqual([MONDAY])
    expect(read('since Monday', WEDNESDAY)).toEqual([MONDAY])
  })

  it('reads weeks and counts from today', () => {
    expect(read('next week')).toEqual(['2026-11-02'])
    expect(read('this week', WEDNESDAY)).toEqual([MONDAY])
    expect(read('last week')).toEqual(['2026-10-19'])
    expect(read('two weeks ago')).toEqual(['2026-10-12'])
    expect(read('a week ago')).toEqual(['2026-10-19'])
    expect(read('3 days ago')).toEqual(['2026-10-23'])
    expect(read('in 2 weeks')).toEqual(['2026-11-09'])
    expect(read('in a day')).toEqual(['2026-10-27'])
    expect(read('two weeks from now')).toEqual(['2026-11-09'])
    expect(read('a week from  now')).toEqual(['2026-11-02'])
  })

  it('reads now, immediately and right away as today', () => {
    for (const phrase of ['now', 'Immediately', 'right away']) expect(read(phrase), phrase).toEqual([MONDAY])
  })

  it('reads a month and day as the nearest such date, and an ISO date as it is', () => {
    expect(read('November 2')).toEqual(['2026-11-02'])
    expect(read('Nov. 2nd')).toEqual(['2026-11-02'])
    expect(read('2 November 2026')).toEqual(['2026-11-02'])
    expect(read('5th of January')).toEqual(['2027-01-05'])
    expect(read('September 30')).toEqual(['2026-09-30'])
    expect(read('2026-10-01')).toEqual(['2026-10-01'])
  })

  it('reads a weekday with its date as that date, and as nothing when the date falls on another day', () => {
    expect(read('Monday, November 2')).toEqual(['2026-11-02'])
    expect(read('starting Monday November 2nd, 2026')).toEqual(['2026-11-02'])
    expect(read('Friday, 6 November')).toEqual(['2026-11-06'])
    expect(read('Tuesday, November 2')).toEqual([])
    expect(datePhrasesIn('Starting Monday, November 2: a recognition routine for Mortgage Servicing.')).toEqual(['Starting Monday, November 2'])
  })

  it('reads nothing it cannot place', () => {
    expect(read('February 30')).toEqual([])
    expect(read('2026-02-30')).toEqual([])
    expect(read('after the holidays')).toEqual([])
    expect(read('next month')).toEqual([])
  })
})

describe('datePhrasesIn', () => {
  it('finds each date phrase as written, and no routine or interval', () => {
    expect(datePhrasesIn('Deposit Account Services starts workload rebalancing from Monday, check-ins every two weeks.')).toEqual(['from Monday'])
    expect(datePhrasesIn('Weekly one-on-ones on Mondays for team c, every 2 weeks.')).toEqual([])
    expect(datePhrasesIn('Coaching began two weeks ago; review next Friday.')).toEqual(['two weeks ago', 'next Friday'])
    expect(datePhrasesIn('Recognition routine for Retirement Accounts starting November 2.')).toEqual(['November 2'])
    expect(datePhrasesIn('Started 2026-10-12 on Retail Lending Operations.')).toEqual(['2026-10-12'])
    expect(datePhrasesIn('Deposit Account Services starts coaching now; Mortgage Servicing right away.')).toEqual(['now', 'right away'])
    // "from now" belongs to its count, and "now" inside another word is no phrase.
    expect(datePhrasesIn('Coaching for Deposit Account Services starts two weeks from now.')).toEqual(['two weeks from now'])
    expect(datePhrasesIn('Nowhere do we know of a snowy start.')).toEqual([])
  })
})

describe('formatLongDate', () => {
  it('names the weekday with the full date', () => {
    expect(formatLongDate(MONDAY)).toBe('Monday, October 26, 2026')
    expect(formatLongDate('2026-11-01')).toBe('Sunday, November 1, 2026')
  })
})
