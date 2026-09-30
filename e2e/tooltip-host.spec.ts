import { expect, test } from '@playwright/test'

// The route layout always renders the shared `#tip` host; its layer comes from
// the `--z-index-tooltip` theme token. A token in the wrong namespace emits an
// unused CSS variable and drops the `z-tooltip` class silently, so assert the
// computed value rather than the class name (layers: overlays z-40, tip 45,
// dev tag z-50).
test('tooltip host stays layered above overlays and below the dev tag', async ({ page }) => {
  await page.goto('/')

  const tip = page.locator('#tip')
  await expect(tip).toBeAttached()
  await expect(tip).toHaveCSS('position', 'fixed')
  await expect(tip).toHaveCSS('z-index', '45')
  await expect(tip).toHaveCSS('pointer-events', 'none')
})
