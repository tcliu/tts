#!/usr/bin/env node
// Rebuilds the Postgres schema from `sql/schema.sql`: drops this app's schema and
// reapplies it. Every table statement in the schema is `create table if not
// exists`, so a changed constraint or column reaches an existing database only
// this way. Production only (dev recreates its SQLite file on delete); the drop
// is destructive, so `--yes` is required.
import { readFile } from 'node:fs/promises'
import {
  createDbPool,
  getSchemaName,
  getVerifyTables,
  quoteIdentifier,
  resolveScriptProfile,
} from './db-config.mjs'
import { errorMessage, logEvent } from './log-event.mjs'
import { splitSqlStatements } from './sql-statements.mjs'

const startedAt = Date.now()
const profile = resolveScriptProfile()

if (profile !== 'prod') {
  console.error(
    'recreate-schema.mjs only supports PROFILE=prod. For dev, delete the SQLite file and restart the server.',
  )
  process.exit(1)
}

const schemaName = getSchemaName()
if (!schemaName) {
  console.error('Missing SCHEMA_NAME: set it in .env.vercel or the environment.')
  process.exit(1)
}
if (schemaName === 'public') {
  console.error('Refusing to drop the shared "public" schema: set SCHEMA_NAME to this app\'s own schema.')
  process.exit(1)
}
if (!process.argv.includes('--yes')) {
  console.error(
    `This drops every table in schema "${schemaName}" and cannot be undone.\nRe-run with --yes to confirm.`,
  )
  process.exit(1)
}

let statements
try {
  statements = splitSqlStatements(await readFile(new URL('../sql/schema.sql', import.meta.url), 'utf8'))
} catch (error) {
  logEvent({
    action: 'schema_recreate_error',
    details: { profile, schema: schemaName, source: 'sql/schema.sql', elapsed_ms: Date.now() - startedAt, error: errorMessage(error) },
  })
  process.exit(1)
}

const schema = quoteIdentifier(schemaName)
const verifyTables = getVerifyTables()
const pool = createDbPool()

try {
  // One client for the whole run: `set search_path` is session-scoped, so a
  // pooled query could apply the unqualified DDL to another connection (and
  // land in `public`) while this script still reported success.
  const client = await pool.connect()
  try {
    logEvent({ action: 'schema_recreate_start', details: { profile, schema: schemaName, source: 'sql/schema.sql' } })
    await client.query(`drop schema if exists ${schema} cascade`)
    await client.query(`create schema ${schema}`)
    await client.query(`set search_path to ${schema}`)
    for (const statement of statements) {
      await client.query(statement)
    }
    const tables =
      verifyTables.length > 0
        ? (
            await client.query(
              `select table_name from information_schema.tables where table_schema = $1 and table_name in (${verifyTables
                .map((_, index) => `$${index + 2}`)
                .join(', ')}) order by table_name`,
              [schemaName, ...verifyTables],
            )
          ).rows.map(row => row.table_name)
        : []
    const missing = verifyTables.filter(table => !tables.includes(table))
    logEvent({
      action: 'schema_recreate_end',
      details: { profile, schema: schemaName, elapsed_ms: Date.now() - startedAt, tables },
    })
    if (missing.length > 0) {
      logEvent({
        action: 'schema_recreate_incomplete',
        details: { profile, schema: schemaName, missing, level: 'ERROR' },
      })
      process.exitCode = 1
    }
  } finally {
    client.release()
  }
} catch (error) {
  logEvent({
    action: 'schema_recreate_error',
    details: { profile, schema: schemaName, elapsed_ms: Date.now() - startedAt, error: errorMessage(error) },
  })
  process.exitCode = 1
} finally {
  await pool.end()
}
