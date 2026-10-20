import { chromium, type FullConfig } from '@playwright/test'

// Warm the dev server before the suite. Vite re-optimizes client dependencies on
// the first browser hit and then reloads the page; a spec that is already
// navigating loses its editor mid-assertion and fails on a cold cache. Loading the
// editor once here settles the optimizer (and the first on-demand compile) before
// any spec runs.
async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use?.baseURL
  if (!baseURL) {
    return
  }
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.goto(baseURL, { waitUntil: 'networkidle' })
    await page.locator('.cm-content').waitFor({ state: 'visible', timeout: 60_000 })
  } finally {
    await browser.close()
  }
}

export default globalSetup
