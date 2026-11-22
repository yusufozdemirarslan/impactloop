// Ask's conversations without the model (R-13, UX-22): stored answers stand in for live ones. Starting a new
// conversation points back to the earlier one only when "Your conversations" lists it; a conversation whose turns the
// role cannot see is not listed, so the toast leaves that half out.
import { expect, signIn, signOut, test } from './fixtures'
import { storeAnswer } from './helpers'

test('New conversation points back to the earlier conversation only when Your conversations lists it', async ({ page }) => {
  const toast = page.getByRole('status').filter({ hasText: 'New conversation started' })
  const conversation = page.getByRole('region', { name: 'Conversation', exact: true })

  // Listed: the demo account's own Mortgage Servicing answer.
  const question = 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?'
  const listed = await storeAnswer('jordan', question)
  await signIn(page, 'jordan')
  await page.goto(`/ask?c=${listed}`)
  await expect(conversation.locator('article').getByText(question, { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Your conversations' }).getByRole('link', { name: question, exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'New conversation' }).click()
  await expect(toast).toHaveText('New conversation started. Reopen the earlier one from Your conversations.')
  await expect(conversation.locator('article')).toHaveCount(0)
  // The expanded view covers the header: collapsed, the header's account menu is in reach again (D165).
  await page.getByRole('button', { name: 'Collapse', exact: true }).click()
  await signOut(page)

  // Not listed: the manager of Mortgage Servicing and Deposit Account Services asked about Credit Card Services, so the answer stays hidden in that role.
  const unlisted = await storeAnswer('sam', 'Is the recognition routine on Credit Card Services working?')
  await signIn(page, 'sam')
  await page.goto(`/ask?c=${unlisted}`)
  const hidden = page.getByText('Answers your current role cannot see are not shown here.', { exact: true })
  await expect(hidden).toBeVisible()
  await expect(page.getByRole('region', { name: 'Your conversations' }).getByText(/Credit Card Services/)).toHaveCount(0)
  await page.getByRole('button', { name: 'New conversation' }).click()
  await expect(toast).toHaveText('New conversation started.')
  await expect(hidden).toHaveCount(0)
})
