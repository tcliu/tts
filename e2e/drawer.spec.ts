import { expect, test } from '@playwright/test'

// Guards the preview drawer presentation: docked inline at `lg` and above
// (visible without pressing the toggle) and an overlay below it. This covers
// the CSS-first first-paint default.
test('drawer: docked at desktop width, overlay on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.locator('.cm-content')).toBeVisible()

  const newDocument = page.getByRole('button', { name: 'New document' })
  // Docked by default: the pane is in the layout with no toggle press.
  await expect(newDocument).toBeVisible()

  // Narrow: the pane floats closed, so it is hidden until the toggle opens it.
  await page.setViewportSize({ width: 600, height: 800 })
  await expect(newDocument).toBeHidden()
  await page.getByRole('button', { name: 'Documents' }).click()
  await expect(newDocument).toBeVisible()

  // The floating pane paints above its backdrop: the drawer's own control is
  // the topmost element at its centre once the slide settles, so a click there
  // reaches the drawer instead of dismissing it through the backdrop.
  await expect
    .poll(async () => {
      const box = await newDocument.boundingBox()
      if (!box) return false
      return newDocument.evaluate(
        (el, point) => Boolean(el.contains(document.elementFromPoint(point.x, point.y))),
        { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      )
    })
    .toBe(true)
})
