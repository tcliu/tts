import { readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

export function propertiesFile(): string {
  const override = (process.env.TTS_PROPERTIES_FILE || '').trim()
  if (override) return override
  if (process.env.VERCEL === '1') return path.resolve('/tmp', '.data', 'admin-properties.json')
  return path.resolve(process.cwd(), '.data', 'admin-properties.json')
}

// Hot synthesis-path getters (`rate-limit`, `edge-tts`, `tts-cache`) read through
// this cache, so keep the window generous: a sync `readFileSync` happens at
// most once per window per process, and a write invalidates it.
const FILE_CACHE_TTL_MS = 30_000
let fileCache: { values: Record<string, unknown>; expiresAt: number } | null = null

export function readFileValues(): Record<string, unknown> {
  const now = Date.now()
  if (fileCache && now < fileCache.expiresAt) {
    return fileCache.values
  }
  let values: Record<string, unknown> = {}
  try {
    const raw = readFileSync(propertiesFile(), 'utf-8')
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      values = parsed as Record<string, unknown>
    }
  } catch {
    values = {}
  }
  fileCache = { values, expiresAt: now + FILE_CACHE_TTL_MS }
  return values
}

// Drop the cached file snapshot so the next read re-reads from disk.
export function resetFileCache(): void {
  fileCache = null
}

export async function writeFileValues(values: Record<string, unknown>): Promise<void> {
  const file = propertiesFile()
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(values, null, 2), 'utf-8')
  fileCache = null
}
