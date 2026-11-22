// Planted ground-truth decisions (data/ground_truth.json) reach their verdicts and caveats, on the
// intervention screen and through Ask: positive (Mortgage Servicing), negative (D), no effect (F) and the one
// confounded by the company-wide scheduling change (H). The Ask half asks the live model, so it runs in the full check
// only (@live).
import { BANNED_PHRASES } from '../../shared/domain'
import { expect, signIn, test } from './fixtures'
import { askQuestion } from './helpers'

const PLANTED = [
  { id: 'IL-1042', story: 'positive', as: 'jordan', question: 'Did adding weekly one-on-ones reduce turnover on Mortgage Servicing?', verdict: 'Meaningful improvement', confidence: 'Moderate', caveat: null },
  { id: 'IL-0984', story: 'negative', as: 'jordan', question: 'Did workload rebalancing on Card Fraud Detection work?', verdict: 'Decline', confidence: 'Moderate', caveat: null },
  { id: 'IL-1043', story: 'no effect', as: 'jordan', question: 'Is the recognition routine on Credit Card Services working?', verdict: 'No meaningful change', confidence: 'Moderate', caveat: null },
  { id: 'IL-1044', story: 'confounded', as: 'jordan', question: 'Absenteeism fell on Small Business Banking after the work-schedule redesign. Did the redesign do that?', verdict: 'No meaningful change', confidence: 'Moderate', caveat: 'Change matched similar teams.' },
] as const

const expected = (p: (typeof PLANTED)[number]) => `${p.verdict}, Tier 3, ${p.confidence}${p.caveat ? `, "${p.caveat}"` : ''}`

for (const p of PLANTED) {
  test(`${p.id} (${p.story}) shows ${expected(p)}`, async ({ page }) => {
    await signIn(page, p.as)
    await page.goto(`/interventions/${p.id}`)
    await expect(page.getByRole('heading', { level: 2, name: p.verdict, exact: true })).toBeVisible()
    await expect(page.getByText('Tier 3', { exact: false }).first()).toBeVisible()
    await expect(page.getByText(`${p.confidence} confidence`, { exact: true }).first()).toBeVisible()
    if (p.caveat) await expect(page.getByText(p.caveat, { exact: true }).first()).toBeVisible()
    await expect(page.getByRole('figure').first().getByText('Start', { exact: true })).toBeVisible()
  })
}

test.describe('live model', { tag: '@live' }, () => {
  // One retry, for an AI service failure. Any answer but a withheld one comes back from the cache on the retry (FR-19),
  // so a misrouted answer still fails; a withheld answer is not stored, so the retry asks again (the eval counts those).
  test.describe.configure({ retries: 1 })

  for (const p of PLANTED) {
    // Ask returns the screen's verdict: the rules decide, the model only routes and explains.
    test(`Ask about ${p.id} (${p.story}) returns ${expected(p)}`, async ({ page }) => {
      await signIn(page, p.as)
      const { answer, json } = await askQuestion(page, p.question)
      const v = json.verdicts.find((x: { interventionId: string }) => x.interventionId === p.id)
      expect(v, `Ask routed to ${json.verdicts.map((x: { interventionId: string }) => x.interventionId).join(', ') || json.answerType}`).toBeTruthy()
      expect(v.assessment).toMatchObject({ state: 'verdict', label: p.verdict, tier: 3, confidence: p.confidence })
      expect(v.assessment.matchedSimilarTeams).toBe(!!p.caveat)
      await expect(answer.getByRole('heading', { name: p.verdict, exact: true })).toBeVisible()
      if (p.caveat) await expect(answer.getByText(p.caveat, { exact: true }).first()).toBeVisible()
      for (const banned of BANNED_PHRASES) expect(String(json.explanation ?? '').toLowerCase()).not.toMatch(new RegExp(`\\b${banned}\\b`))
    })
  }
})
