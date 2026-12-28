// The site's own visit counter: a real load adds one to the real database,
// and the system admin's page shows the numbers. The demo has no system
// admin to sign in as, so on that page the server's answers are made up.
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const python = process.env.PYTHON ?? 'python'
const backend = resolve(import.meta.dirname, '../../backend')

function counted(): number[] {
  return execFileSync(python, [`${import.meta.dirname}/visit_count.py`], {
    cwd: backend,
    env: { ...process.env, PYTHONPATH: backend },
  }).toString().trim().split(' ').map(Number)
}

// Playwright says it is a robot, and robots are not counted.
const asPerson = (page: Page) =>
  page.addInitScript("Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false })")

const isVisit = (r: { url(): string; request(): { method(): string } }) => r.url().endsWith('/visits') && r.request().method() === 'POST'

test.describe('counting', () => {
  test.use({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/160.0.0.0 Safari/537.36' })

  test('two loads are two visits by one visitor, and moving between pages adds none', async ({ page }) => {
    await asPerson(page)
    const [views, visitors] = counted()
    let sent = 0
    page.on('request', (r) => { if (r.url().endsWith('/visits') && r.method() === 'POST') sent += 1 })
    for (const path of ['/demo', '/privacy']) {
      const answer = page.waitForResponse(isVisit)
      await page.goto(path)
      expect((await answer).status()).toBe(204)
    }
    await page.getByRole('link', { name: 'תנאי שימוש' }).first().click()
    await expect(page).toHaveURL(/\/terms$/)
    expect(sent).toBe(2)
    expect(counted()).toEqual([views + 2, visitors + 1])
  })

  test('a robot is not counted', async ({ page }) => {
    let sent = 0
    page.on('request', (r) => { if (r.url().endsWith('/visits')) sent += 1 })
    await page.goto('/demo')
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    expect(sent).toBe(0)
  })
})

const OWNER = { id: 1, email: 'owner@example.com', display_name: 'בעלים', role: 'system_admin', institution_slug: 'demo', is_demo: false, has_password: false, can_set_password: false }
const day = (n: number) => new Date(Date.UTC(2026, 10, 29 + n)).toISOString().slice(0, 10)
const USAGE = {
  days: Array.from({ length: 30 }, (_, i) => ({ day: day(i), views: (i * 7) % 11, visitors: ((i * 7) % 11) >> 1 })),
  weeks: Array.from({ length: 12 }, (_, i) => ({ week: day(i * 7 - 56), sign_ups: i % 3, bookings: i, check_ins: i * 2 })),
}

for (const [name, viewport, colorScheme] of [
  ['computer', { width: 1280, height: 860 }, 'light'],
  ['phone-dark', { width: 360, height: 780 }, 'dark'],
] as const) {
  test(`the system admin sees the numbers (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await page.route('**/auth/refresh', (r) => r.fulfill({ json: { access_token: 't', token_type: 'bearer', expires_in: 900, user: OWNER }, headers: { 'access-control-allow-origin': 'http://localhost:5174', 'access-control-allow-credentials': 'true' } }))
    await page.route('http://localhost:8001/system/**', (r) => {
      const headers = { 'access-control-allow-origin': 'http://localhost:5174', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization, content-type' }
      return r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers }) : r.fulfill({ json: r.request().url().endsWith('/usage') ? USAGE : [], headers })
    })
    await page.goto('/system')
    const section = page.getByRole('region', { name: 'שימוש באתר' })
    await expect(section.getByRole('table', { name: 'שימוש לפי שבוע' }).getByRole('row')).toHaveCount(13)
    await section.getByText('הימים שבהם היו כניסות').click()
    const found = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
    expect(found.violations.map((v) => `${v.id}: ${v.nodes[0].html}`)).toEqual([])
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true)
    await section.getByText('הימים שבהם היו כניסות').click()
    await section.screenshot({ path: `test-results/usage-${name}.png` })
    expect(await page.evaluate("localStorage.getItem('studyspot:visits-not-counted')")).toBe('1')
  })
}
