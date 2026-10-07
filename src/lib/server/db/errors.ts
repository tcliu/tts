export function isUniqueViolation(error: unknown) {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code
    if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY' || code === '23505') {
      return true
    }
  }
  return error instanceof Error && error.message.includes('UNIQUE constraint failed')
}

// The Neon driver surfaces transport failures as non-Error values (DOM-style
// ErrorEvent from the underlying fetch/WebSocket); normalize those so every
// database failure is a real Error with a classifiable message.
export function toDbError(error: unknown): Error {
  return error instanceof Error ? error : new Error('Database unavailable', { cause: error })
}
