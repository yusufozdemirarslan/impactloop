// Planted ground-truth decisions (data/ground_truth.json) reach their verdicts and caveats, on the
// intervention screen and through Ask: positive (Team C), negative (D), no effect (F) and the one
// confounded by the company-wide scheduling change (H).
import { expect, signIn, test } from './fixtures'
import { askQuestion } from './helpers'

const PLANTED = [
  { id: 'IL-1042', story: 'positive', as: 'jordan', question: 'Did adding weekly one-on-ones reduce turnover on Team C?', verdict: 'Meaningful improvement', confidence: 'Moderate', caveat: null },
  { id: 'IL-0984', story: 'negative', as: 'jordan', question: 'Did workload rebalancing on Team D work?', verdict: 'Decline', confidence: 'Moderate', caveat: null },
  { id: 'IL-1043', story: 'no effect', as: 'jordan', question: 'Is the recognition routine on Team F working?', verdict: 'No meaningful change', confidence: 'Moderate', caveat: null },
  { id: 'IL-1044', story: 'confounded', as: 'jordan', question: 'Absenteeism fell on Team H after the work-schedule redesign. Did the redesign do that?', verdict: 'No meaningful change', confidence: 'Moderate', caveat: 'Change matched similar teams.' },
] as const

for (const p of PLANTED) {
  test(`${p.id} (${p.story}) shows ${p.verdict}, Tier 3, ${p.confidence}${p.caveat ? `, "${p.caveat}"` : ''}`, async ({ page }) => {
    await signIn(page, p.as)
    await page.goto(`/interventions/${p.id}`)
    await expect(page.getByRole('heading', { level: 2, name: p.verdict, exact: true })).toBeVisible()
    await expect(page.getByText('Tier 3', { exact: false }).first()).toBeVisible()
    await expect(page.getByText(`${p.confidence} confidence`, { exact: true }).first()).toBeVisible()
    if (p.caveat) await expect(page.getByText(p.caveat, { exact: true }).first()).toBeVisible()
    await expect(page.getByRole('figure').first().getByText('Start', { exact: true })).toBeVisible()

    // Ask returns the same verdict: the rules decide, the model only routes and explains.
    const { answer, json } = await askQuestion(page, p.question)
    const v = json.verdicts.find((x: { interventionId: string }) => x.interventionId === p.id)
    expect(v, `Ask routed to ${json.verdicts.map((x: { interventionId: string }) => x.interventionId).join(', ') || json.answerType}`).toBeTruthy()
    expect(v.assessment).toMatchObject({ state: 'verdict', label: p.verdict, tier: 3, confidence: p.confidence })
    expect(v.assessment.matchedSimilarTeams).toBe(!!p.caveat)
    await expect(answer.getByRole('heading', { name: p.verdict, exact: true })).toBeVisible()
    if (p.caveat) await expect(answer.getByText(p.caveat, { exact: true }).first()).toBeVisible()
    for (const banned of ['caused', 'proved', 'because of', 'due to', 'led to', 'drove', 'resulted in']) expect(String(json.explanation ?? '').toLowerCase()).not.toMatch(new RegExp(`\\b${banned}\\b`))
  })
}
