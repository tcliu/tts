import { expect, type APIRequestContext, type Page } from '@playwright/test'

// Cross-flow helpers for the browser suite. Throwaway accounts follow the
// `e2e_<purpose>_<timestamp>` convention and are deleted by global-teardown.

export function uniqueStamp(): string {
  return Date.now().toString(36)
}

export interface E2eAccount {
  username: string
  email: string
  password: string
}

export function makeAccount(purpose: string): E2eAccount {
  const username = `e2e_${purpose}_${uniqueStamp()}`
  return { username, email: `${username}@example.com`, password: 'SmokeTest1234!xyz' }
}

// Register through the real form and wait for the authenticated session. The
// editor (and its login dialog) is on screen before the register response's
// session cookie lands, so wait for the session itself before calling the
// session-bound API.
export async function registerAccount(page: Page, account: E2eAccount): Promise<void> {
  await page.goto('/login')

  // Clicks before SvelteKit hydration are lost, so re-click until the form appears.
  const registerTab = page.getByRole('button', { name: 'Create account' })
  const emailInput = page.locator('input[type="email"]')
  await expect(async () => {
    if (!(await emailInput.isVisible())) await registerTab.click()
    await expect(emailInput).toBeVisible()
  }).toPass()
  const form = page.locator('form').filter({ has: emailInput })
  await form.locator('input[type="text"]').fill(account.username)
  await form.locator('input[type="email"]').fill(account.email)
  await form.locator('input[type="password"]').fill(account.password)
  await form.getByRole('button', { name: 'Continue' }).click()

  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('.cm-content')).toBeVisible()
  await expect
    .poll(async () => {
      const session = await page.request.get('/api/auth/session')
      return session.ok() ? ((await session.json()).user?.username ?? null) : null
    })
    .toBe(account.username)
}

export interface E2eDocument {
  id: string
  name: string
  content: string
}

export async function createDocument(request: APIRequestContext, document: E2eDocument): Promise<void> {
  const created = await request.put('/api/documents', {
    data: { ...document, updated_at: Date.now() },
  })
  if (!created.ok()) throw new Error(`PUT /api/documents -> ${created.status()}: ${await created.text()}`)
}
