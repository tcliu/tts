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
