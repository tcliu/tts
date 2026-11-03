import { expect, test } from '@playwright/test'
import { createDocument, makeAccount, registerAccount, uniqueStamp } from './helpers'

const stamp = uniqueStamp()
const account = makeAccount('documents')
const alpha = { id: `da${stamp}`, name: `Alpha ${stamp}`, content: `Alpha content ${stamp}.` }
const beta = { id: `db${stamp}`, name: `Beta ${stamp}`, content: `Beta content ${stamp}.` }

// AGENTS: document navigation is reflected in the URL as {base}/{docId} and
// history-backed, so Back/Forward moves between documents.
test('documents: drawer switches documents and history walks back', async ({ page }) => {
  await registerAccount(page, account)
  await createDocument(page.request, alpha)
  await createDocument(page.request, beta)

  await page.getByRole('button', { name: alpha.name }).click()
  await expect(page).toHaveURL(new RegExp(`/${alpha.id}$`))
  await expect(page.locator('.cm-content')).toContainText(alpha.content)

  await page.getByRole('button', { name: beta.name }).click()
  await expect(page).toHaveURL(new RegExp(`/${beta.id}$`))
  await expect(page.locator('.cm-content')).toContainText(beta.content)

  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`/${alpha.id}$`))
  await expect(page.locator('.cm-content')).toContainText(alpha.content)
})

// The history entries are shallow navigations, so a browser Back must still
// run the editor's own discard guard instead of dropping the draft.
test('documents: back on a dirty draft prompts and keeps the draft', async ({ page }) => {
  const guardAccount = makeAccount('docguard')
  await registerAccount(page, guardAccount)
  await createDocument(page.request, alpha)
  await createDocument(page.request, beta)

  await page.getByRole('button', { name: alpha.name }).click()
  await expect(page).toHaveURL(new RegExp(`/${alpha.id}$`))
  await page.getByRole('button', { name: beta.name }).click()
  await expect(page).toHaveURL(new RegExp(`/${beta.id}$`))

  await page.locator('.cm-content').click()
  await page.keyboard.type('unsaved-edit')

  await page.goBack()
  await expect(page.getByRole('dialog')).toContainText('Discard unsaved changes?')
  // The prompt keeps the current document; the URL reverts to it.
  await expect(page).toHaveURL(new RegExp(`/${beta.id}$`))
  await page.getByRole('dialog', { name: 'Discard unsaved changes?' }).getByLabel('Close').click()
  await expect(page.locator('.cm-content')).toContainText('unsaved-edit')
})
