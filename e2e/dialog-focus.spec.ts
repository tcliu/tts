import { expect, test } from '@playwright/test'

// Guards the highest-risk dialog interaction: opening a dialog moves focus
// inside it, Escape closes it, and focus returns to the trigger that opened it.
test('dialog: focus moves into the dialog, Escape closes it, focus returns to the trigger', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.cm-content')).toBeVisible()

  const trigger = page.getByRole('button', { name: 'Settings' })
  await trigger.click()

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect
    .poll(async () => page.evaluate(() => document.activeElement?.closest('[role="dialog"]') != null))
    .toBe(true)

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
})

// A WebKit click does not focus a button, so the settings dialog's voice
// dropdowns must take the arrow keys themselves: a click that leaves focus on
// the dialog still moves the listbox highlight instead of scrolling it.
test('settings: a mouse-opened voice dropdown owns the arrow keys', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.cm-content')).toBeVisible()
  await page.getByRole('button', { name: 'Settings' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()

  const trigger = dialog.getByRole('combobox', { name: 'English Spoken language' })
  // Dispatch a click without the browser's focus side effect (the WebKit
  // behavior), then assert the panel took focus and the arrow moved the row.
  await trigger.dispatchEvent('click')
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  await expect(trigger).toBeFocused()

  const before = await trigger.getAttribute('aria-activedescendant')
  expect(before).not.toBeNull()
  const scroller = dialog.locator('.overflow-y-auto').first()
  const scrollBefore = await scroller.evaluate(element => element.scrollTop)

  await page.keyboard.press('ArrowDown')
  await expect.poll(() => trigger.getAttribute('aria-activedescendant')).not.toBe(before)
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  await expect.poll(() => scroller.evaluate(element => element.scrollTop)).toBe(scrollBefore)
})
