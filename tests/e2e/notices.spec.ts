// The notices bell (R-16): its name counts unread notices, "1 unread notice" in the singular (A11Y-12); a notice that opens
// a screen is a link, which shows where it goes and closes the panel (A11Y-10); and the panel says when its list is still
// loading or could not load, with Try again (UX-14). The notices are served by the test itself, so the counts are known
// and nothing is marked read in the database.
import type { Page } from '@playwright/test'
import type { NotificationsDto } from '../../shared/api'
import { allowed, BELL, expect, noticeLinks, signIn, test } from './fixtures'

const AT = '2026-10-26T12:00:00.000Z'
const NOTICES: NotificationsDto['notifications'] = [
  { id: 9101, kind: 'overdue', text: 'Check-in 2 for Weekly one-on-ones on Mortgage Servicing (IL-1042) is overdue.', link: '/check-ins?intervention=IL-1042', createdAt: AT, readAt: null },
  { id: 9102, kind: 'quarter', text: 'Q3 2026 results arrived. Verdicts and charts are up to date.', link: '/app', createdAt: AT, readAt: null },
  { id: 9103, kind: 'review', text: 'A reviewer looked at an answer you flagged.', link: null, createdAt: AT, readAt: null },
]

/** The open panel: the "Notices" title and what follows it. */
const panel = (page: Page) => page.getByText('Notices', { exact: true }).locator('xpath=..')

/** Answers the bell's list with `unread` unread notices, and its "mark read" itself. */
async function serveNotices(page: Page, unread: () => number) {
  await page.route(
    (url) => url.pathname === '/api/notifications',
    (route) => route.fulfill({ json: { notifications: NOTICES, unread: unread() } satisfies NotificationsDto }),
  )
  await page.route(
    (url) => url.pathname === '/api/notifications/read',
    (route) => route.fulfill({ status: 204 }),
  )
}

test('the bell counts one unread notice in the singular, and each notice that opens a screen is a link (A11Y-10, A11Y-12)', async ({ page }) => {
  await signIn(page, 'jordan')
  let unread = 1
  await serveNotices(page, () => unread)
  await page.goto('/app')
  const bell = page.getByRole('button', { name: BELL })
  await expect(bell).toHaveAccessibleName('1 unread notice')
  unread = 3
  await page.reload()
  await expect(bell).toHaveAccessibleName('3 unread notices')

  await bell.click()
  // Links to the screens the notices open; the one with nowhere to go stays text.
  await expect(noticeLinks(page)).toHaveCount(2)
  const overdue = noticeLinks(page).filter({ hasText: 'Check-in 2 for Weekly one-on-ones on Mortgage Servicing (IL-1042) is overdue.' })
  await expect(overdue).toHaveAttribute('href', '/check-ins?intervention=IL-1042')
  await expect(noticeLinks(page).filter({ hasText: 'Q3 2026 results arrived.' })).toHaveAttribute('href', '/app')
  await expect(panel(page).getByText('A reviewer looked at an answer you flagged.')).toBeVisible()
  await expect(panel(page).getByRole('button')).toHaveCount(0)

  await overdue.click()
  await expect(page).toHaveURL(/\/check-ins\?intervention=IL-1042$/)
  await expect(bell).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByText('Notices', { exact: true })).toHaveCount(0)
})

test('after a reset on Administration the bell lists its notice without a page change (B19)', async ({ page }) => {
  await signIn(page, 'riley')
  // The reset, its notice and the data's new revision are served here, so the data stays as it is.
  let reset = false
  const notice: NotificationsDto['notifications'][number] = { id: 9104, kind: 'reset', text: 'The data was reset to the original synthetic data.', link: '/admin', createdAt: AT, readAt: null }
  await page.route(
    (url) => url.pathname === '/api/notifications',
    (route) => route.fulfill({ json: { notifications: reset ? [notice] : [], unread: reset ? 1 : 0 } satisfies NotificationsDto }),
  )
  await page.route(
    (url) => url.pathname === '/api/notifications/read',
    (route) => route.fulfill({ status: 204 }),
  )
  await page.route('**/api/meta', async (route) => {
    const response = await route.fetch()
    const meta = await response.json()
    await route.fulfill({ response, json: { ...meta, dataRevision: meta.dataRevision + (reset ? 1 : 0) } })
  })
  let sent: unknown
  await page.route('**/api/admin/reset', (route) => {
    reset = true
    sent = route.request().postDataJSON()
    return route.fulfill({ json: { ok: true, message: 'Original data restored, with the risk register, library and playbook, and the reviewer modes are off. Loopy conversations were removed. Accounts, audit logs, test reports and AI spending were kept.' } })
  })
  await page.goto('/admin')
  const bell = page.getByRole('button', { name: BELL })
  await expect(bell).toHaveAccessibleName('Notices')
  await page.getByRole('button', { name: 'Reset demo data' }).click()
  await page.getByRole('group', { name: 'Reset to the original data?' }).getByRole('button', { name: 'Reset demo data' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Original data restored,' })).toBeVisible()
  expect(sent).toEqual({ confirm: 'RESET' })
  // Still on Administration, the bell has the reset's notice.
  await expect(bell).toHaveAccessibleName('1 unread notice')
  await bell.click()
  await expect(noticeLinks(page).filter({ hasText: 'The data was reset to the original synthetic data.' })).toHaveAttribute('href', '/admin')
})

test('the bell says while its notices load and when they could not, and Try again loads them (UX-14)', async ({ page }) => {
  await signIn(page, 'jordan')
  allowed.statuses.add('500 /api/notifications')
  // The list fails until the test lets it through, and is then held back for a moment, as over a slow network.
  let failing = true
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(
    (url) => url.pathname === '/api/notifications',
    async (route) => {
      if (failing) return route.fulfill({ status: 500, json: { error: 'Notices are unavailable right now. Try again.' } })
      await held
      return route.fulfill({ json: { notifications: NOTICES, unread: 0 } satisfies NotificationsDto })
    },
  )
  await page.goto('/app')
  const bell = page.getByRole('button', { name: BELL })
  await bell.click()
  // Not "No notices yet": the list never arrived.
  const failed = panel(page).getByRole('alert')
  await expect(failed).toContainText('This could not be loaded')
  await expect(failed).toContainText('Notices are unavailable right now. Try again.')
  await expect(panel(page).getByText(/^No notices yet/)).toHaveCount(0)

  failing = false
  await panel(page).getByRole('button', { name: 'Try again' }).click()
  await expect(panel(page).getByRole('status')).toHaveText('Loading notices…')
  await expect(failed).toHaveCount(0)
  release()
  await expect(noticeLinks(page)).toHaveCount(2)
  await expect(panel(page).getByRole('status')).toHaveCount(0)
  // Try again went with the error, so focus went back to the bell, and the panel stayed open.
  await expect(bell).toBeFocused()
  await expect(bell).toHaveAttribute('aria-expanded', 'true')
})
