// The shared fixtures themselves (fixtures.ts): a click is not lost to a response that redraws the page mid-press.
import { expect, test } from './fixtures'

test('a response that lands between a press and its release reaches the page after the click, so the click lands', async ({ page }) => {
  await page.goto('/login')
  let respond = () => {}
  const responded = new Promise<void>((resolve) => (respond = resolve))
  await page.route('**/api/health', async (route) => {
    await responded
    await route.fulfill({ json: { ok: true } })
  })
  // A button whose place moves once the response is in, as Your conversations moves when Loopy's agenda arrives above it.
  // Built as nodes, not an HTML string: the production policy enforces Trusted Types (D197).
  await page.evaluate(() => {
    const above = Object.assign(document.createElement('div'), { id: 'above' })
    const target = Object.assign(document.createElement('button'), { id: 'target', textContent: 'Target' })
    document.body.prepend(above, target)
    target.addEventListener('click', () => ((window as unknown as { clicked: boolean }).clicked = true))
    void fetch('/api/health').then(() => (above.style.height = '300px'))
  })
  const box = (await page.locator('#target').boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  respond()
  // The page has the response (its own record of what it loaded) and has drawn a frame, while the button is still down.
  await expect.poll(() => page.evaluate(() => performance.getEntriesByType('resource').some((e) => e.name.endsWith('/api/health')))).toBe(true)
  await page.evaluate(() => new Promise(requestAnimationFrame))
  await page.mouse.up()
  expect(await page.evaluate(() => (window as unknown as { clicked?: boolean }).clicked)).toBe(true)
  await expect(page.locator('#above')).toHaveCSS('height', '300px')
})
