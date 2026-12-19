// The story scrolls even where the browser refuses a ViewTimeline. Sentry STUDYSPOT-4
// (19 Dec): Chrome 160 threw "Failed to construct 'ViewTimeline': Invalid inset" from
// inside Motion, which builds one for a scroll offset it can map to a native range.
// Here the browser's ViewTimeline is replaced by one that throws the same way.
import { expect, test } from '@playwright/test'

test('the story scrolls with no error when the browser refuses a ViewTimeline', async ({ page }) => {
  await page.addInitScript(() => {
    // Defined, so Motion still believes the browser has it, but every construction fails.
    ;(window as unknown as { ViewTimeline: unknown }).ViewTimeline = class {
      constructor() {
        throw new TypeError("Failed to construct 'ViewTimeline': Invalid inset")
      }
    }
  })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  await page.goto('/demo')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const total = await page.evaluate(() => {
    const section = document.querySelector('section[aria-label^="סיפור"]') as HTMLElement
    return section.offsetHeight
  })
  // Through the whole story, a step at a time, as a reader scrolls.
  for (let y = 0; y <= total; y += Math.round(total / 8)) {
    await page.evaluate((top) => window.scrollTo(0, top), y)
    await page.waitForTimeout(120)
  }
  expect(errors).toEqual([])
})
