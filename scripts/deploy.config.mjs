#!/usr/bin/env node
// deploy.config.mjs — deploy capability selection for this project.
//
// Base targets (vercel, cloudflare) are offered when their required config
// resolves at runtime; a plugin not listed here is inert even though its module
// ships with the shared lib. `heartbeat` is intentionally absent: it activates
// only when CRONJOB_API_KEY is present.
export const plugins = ['env-sync', 'vercel-link']

// Per-target keys that must reach the deployed env (the push universe the
// preflight checks); a `A|B` entry means either key satisfies it. Vercel and a
// Neon-backed Cloudflare need DATABASE_URL; a D1-backed Cloudflare ships the D1
// database name instead (DATABASE_URL is forbidden there).
export const requiredEnv = {
  vercel: ['DATABASE_URL'],
  cloudflare: ['CLOUDFLARE_PROJECT', 'DATABASE_URL|CLOUDFLARE_D1_DATABASE'],
}
