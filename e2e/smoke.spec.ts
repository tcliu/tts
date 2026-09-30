import { expect, test } from '@playwright/test'
import { createDocument, makeAccount, registerAccount, uniqueStamp } from './helpers'

const stamp = uniqueStamp()
const account = makeAccount('smoke')
const docId = `sm${stamp}`
const docName = `smoke ${stamp}`
const docContent = `Smoke test document ${stamp}. Hello world.`

test('smoke: register, create and open a document', async ({ page }) => {
  await registerAccount(page, account)

  // Create via the authenticated session (page.request shares its cookies).
  await createDocument(page.request, { id: docId, name: docName, content: docContent })
  // Open by deep link: URL reflects the doc and the editor shows its content.
  await page.goto(`/${docId}`)
  await expect(page).toHaveURL(new RegExp(`/${docId}$`))
  await expect(page.locator('.cm-content')).toContainText(docContent)
})
