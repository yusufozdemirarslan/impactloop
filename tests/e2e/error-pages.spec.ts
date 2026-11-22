// Pages shown in place of a screen. An intervention or team that does not exist, or is outside the role's scope, gets
// Page not found or Not available, as an unknown address or a screen the role may not open does: a browser title that
// names no record, a heading that takes focus after a page change inside the app, and one action of its own, home, beside
// the header's Log shortcut, which keeps its solid teal there too (E2E-04, B21, D166). A screen that fails to draw shows
// the app's own error page instead of React Router's developer screen (K7).
import { test as unguarded } from '@playwright/test'
import { allowed, expect, signIn, test } from './fixtures'

/** The header's Log shortcut: solid teal on every screen, these included (D166). */
const logShortcut = (page: import('@playwright/test').Page) => page.locator('a[title="Log intervention"]')

test('an intervention or team that does not exist reads Page not found (E2E-04, B21)', async ({ page }) => {
  for (const path of ['/interventions/IL-9999', '/teams/QZ']) allowed.statuses.add(`404 ${path}`).add(`404 /api${path}`)
  await signIn(page, 'jordan')
  for (const path of ['/interventions/IL-9999', '/teams/QZ']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1, name: 'This page does not exist' }), path).toBeVisible()
    await expect(page, path).toHaveTitle('Page not found · ImpactLoop')
    await expect(page.getByRole('link', { name: 'Go to your home screen' }), path).toHaveAttribute('href', '/app')
    await expect(page.getByRole('alert'), path).toHaveCount(0)
    await expect(logShortcut(page), path).toHaveCSS('background-color', 'rgb(0, 127, 115)')
  }
})

test('a team or intervention outside the scope reads Not available, with the server’s reason (E2E-04, B21)', async ({ page }) => {
  const outside = [
    ['/teams/K', 'This team is outside your scope.'],
    ['/interventions/IL-1051', 'This intervention is outside your teams.'],
  ]
  for (const [path] of outside) allowed.statuses.add(`403 ${path}`).add(`403 /api${path}`)
  // A people manager of Mortgage Servicing and Deposit Account Services; Identity Theft Response and its IL-1051 belong to another manager.
  await signIn(page, 'sam')
  for (const [path, reason] of outside) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1, name: 'Not available for the people manager role' }), path).toBeVisible()
    await expect(page.getByText(`${reason} Each role sees only what it needs.`, { exact: true }), path).toBeVisible()
    await expect(page, path).toHaveTitle('Not available · ImpactLoop')
    await expect(page.getByRole('link', { name: 'Go to your home screen' }), path).toHaveAttribute('href', '/app')
    await expect(logShortcut(page), path).toHaveCSS('background-color', 'rgb(0, 127, 115)')
  }
  // A team in scope keeps its own title, and the Log shortcut its solid teal.
  await page.goto('/teams/C')
  await expect(page.getByRole('heading', { level: 1, name: 'Mortgage Servicing' })).toBeVisible()
  await expect(page).toHaveTitle('Mortgage Servicing · Team results · ImpactLoop')
  await expect(logShortcut(page)).toHaveCSS('background-color', 'rgb(0, 127, 115)')
})

test('after a page change inside the app, focus goes to the heading of Page not found or Not available (E2E-04)', async ({ page }) => {
  allowed.statuses.add('404 /api/interventions/IL-1042').add('403 /api/teams/C')
  await signIn(page, 'jordan')
  // The entry and the team are gone from the reader's reach by the time their links are followed, as after a reset or a
  // change of teams elsewhere.
  await page.route(
    (url) => url.pathname === '/api/interventions/IL-1042',
    (route) => route.fulfill({ status: 404, json: { error: 'No intervention with that id.' } }),
  )
  await page.route(
    (url) => url.pathname === '/api/teams/C',
    (route) => route.fulfill({ status: 403, json: { error: 'This team is outside your scope.' } }),
  )
  await page.goto('/interventions')
  await page.locator('main tbody a[href="/interventions/IL-1042"]').click()
  await expect(page).toHaveURL(/\/interventions\/IL-1042$/)
  await expect(page.getByRole('heading', { level: 1, name: 'This page does not exist' })).toBeFocused()
  await expect(page).toHaveTitle('Page not found · ImpactLoop')

  await page.goto('/teams')
  await page.locator('main a[href="/teams/C"]').click()
  await expect(page).toHaveURL(/\/teams\/C$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Not available for the HR business partner role' })).toBeFocused()
  await expect(page.getByText('This team is outside your scope. Choose another demo role at the top of the screen.', { exact: true })).toBeVisible()
  await expect(page).toHaveTitle('Not available · ImpactLoop')
})

// React reports the error it caught to the console, which the guarded test would count as a failure; this test expects it.
unguarded('a screen that fails to draw shows the app’s error page, and Try again loads it again (K7)', async ({ page }) => {
  await signIn(page, 'jordan')
  // A response without the shape the screen draws from, as a server and a page of different versions could give.
  await page.route(
    (url) => url.pathname === '/api/interventions/IL-1042',
    (route) => route.fulfill({ json: {} }),
  )
  await page.goto('/interventions/IL-1042')
  await expect(page.getByRole('heading', { level: 1, name: 'This could not be loaded' })).toBeVisible()
  await expect(page.getByText('Something went wrong. Try again.', { exact: true })).toBeVisible()
  await expect(page.getByText(/Unexpected Application Error/)).toHaveCount(0)
  await expect(page).toHaveTitle('This could not be loaded · ImpactLoop')
  // Outside the app shell, the Synthetic data label stays, as on sign-in.
  await expect(page.getByText('Synthetic data', { exact: true })).toBeVisible()

  await page.unrouteAll()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Weekly one-on-ones on Mortgage Servicing' })).toBeVisible()
  await expect(page).toHaveTitle('IL-1042 · Interventions · ImpactLoop')
})
