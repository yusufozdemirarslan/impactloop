// Every account in ACCOUNTS.md (PRD Section 4): sign in, land on the role's home screen, see only the
// account's own data, ask a question where the role has Ask (verdict and chart), and sign out.
import { ACCOUNT, allowed, expect, signIn, signOut, test } from './fixtures'
import { askQuestion, homeTeams } from './helpers'

const ASKERS = [
  { key: 'jordan', teams: /^Team [A-Z]$/, count: 24, question: 'Did adding weekly one-on-ones reduce turnover on Team C?', verdict: 'Meaningful improvement', outside: 'QQ' },
  { key: 'priya', teams: /^Team [A-Z]{2}$/, count: 24, question: 'Did no-meeting Wednesdays raise productivity on Team CC?', verdict: 'No meaningful change', outside: 'C' },
  { key: 'sam', teams: /^Team [CG]$/, count: 2, question: 'Did adding weekly one-on-ones reduce turnover on Team C?', verdict: 'Meaningful improvement', outside: 'D' },
  { key: 'dana', teams: /^Team D$/, count: 1, question: 'Did workload rebalancing on Team D work?', verdict: 'Decline', outside: 'C' },
  { key: 'luis', teams: /^Team QQ$/, count: 1, question: 'Did the flexible hours pilot reduce absenteeism on Team QQ?', verdict: 'No meaningful change', outside: 'C' },
] as const

for (const a of ASKERS) {
  test(`${ACCOUNT[a.key].name} (${ACCOUNT[a.key].role}) sees only their teams and gets a verdict with a chart`, async ({ page }) => {
    await signIn(page, a.key)
    await expect(page).toHaveURL(/\/$/)
    const teams = await homeTeams(page)
    expect(teams).toHaveLength(a.count)
    for (const t of teams) expect(t).toMatch(a.teams)
    // The server refuses another team's data, whatever the screen shows.
    allowed.statuses.add(`403 /api/teams/${a.outside}`)
    expect((await page.request.get(`/api/teams/${a.outside}`)).status()).toBe(403)

    const { answer, json } = await askQuestion(page, a.question)
    expect(json.answerType).toBe('verdict')
    await expect(answer.getByRole('heading', { name: a.verdict, exact: true })).toBeVisible()
    // FR-09: the verdict comes with its chart, marked at the decision's start date.
    const chart = answer.getByRole('figure').first()
    await expect(chart).toBeVisible()
    await expect(chart.getByText('Start', { exact: true })).toBeVisible()
    await expect(answer.getByText('Recommended next step')).toBeVisible()
    for (const v of json.verdicts) expect(teams).toContain(v.teamName)
    await signOut(page)
  })
}

const VIEWERS = [
  { key: 'avery', home: /\/$/, heading: 'Engagement interventions by unit' },
  { key: 'morgan', home: /\/review$/, heading: 'Keep answers accurate and safe' },
  { key: 'riley', home: /\/admin$/, heading: 'Keep ImpactLoop running' },
] as const

for (const v of VIEWERS) {
  test(`${ACCOUNT[v.key].name} (${ACCOUNT[v.key].role}) lands on their home screen and has no Ask screen`, async ({ page }) => {
    await signIn(page, v.key)
    await expect(page).toHaveURL(v.home)
    await expect(page.getByRole('heading', { name: v.heading })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Ask', exact: true })).toHaveCount(0)
    if (v.key === 'avery') {
      // Leaders see units only: four unit cards and no team names.
      for (const unit of ['Ashford Center', 'Bellmont Center', 'Carrow Center', 'Dunmore Center']) await expect(page.getByRole('heading', { name: unit })).toBeVisible()
      await expect(page.getByRole('rowheader')).toHaveCount(0)
      await expect(page.getByText(/\bTeam [A-Z]{1,2}\b/)).toHaveCount(0)
    }
    // The server answers the page itself with 403 for roles without Ask; the app explains why.
    allowed.statuses.add('403 /ask')
    await page.goto('/ask')
    await expect(page.getByRole('heading', { name: /^Not available for the .+ role$/ })).toBeVisible()
    allowed.statuses.add('403 /api/ask')
    expect((await page.request.post('/api/ask', { data: { question: 'Did coaching on Team C work?' } })).status()).toBe(403)
    await page.getByRole('link', { name: 'Go to my home screen' }).click()
    await expect(page).toHaveURL(v.home)
    await signOut(page)
  })
}
