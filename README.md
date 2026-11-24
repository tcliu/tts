# TTS

A responsive text-to-speech web app.

## Setup

- Build the browser app at the project root; the shared UI surface — components,
  icons, actions, global styles, and the shared locale dictionary — arrives as
  the `@codepg/ui-lib` package rather than living in this repo, so `npm install`
  pulls it from npm like any other dependency. Only the app's own components
  stay under `src/lib/`. To change the shared surface, edit the sibling
  `ui-lib` project, publish a new version from there, and bump the dependency
  here.

## Environment variables

`.env.example` is the single example file documenting all knobs; it is never
loaded. Copy it to `.env` (git-ignored) to override locally — Vite loads
`.env` automatically during `npm run dev` — and create `.env.vercel`
(git-ignored) for the values to push to Vercel. Every setting is optional:
the app ships sensible defaults in code (the synthesis cache, for example,
uses `.tts` locally and `/tmp/.tts` on Vercel).

## Deployment (Vercel)

The app ships with `@sveltejs/adapter-vercel` (Node.js runtime) and is ready to
deploy to Vercel.

1. Install the Vercel CLI and log in:

   ```bash
   npx vercel login
   ```

2. Link the repo to your Vercel project once:

   ```bash
   npx vercel link
   ```

   Or skip the manual step: set `VERCEL_PROJECT=<slug>` in `.env.vercel`
   (or pass `npm run deploy -- --project <slug>`). The deploy auto-links an
   unlinked checkout — prompting when the name is unknown and saving the
   answer to `.env.vercel` before syncing env — creating the remote project
   when it does not exist yet. Updating the slug and redeploying switches
   the link interactively after confirmation; a non-interactive run requires
   an explicit `--project <name>` to opt in.

3. Push environment variables (optional; the cache works without them):

   Create `.env.vercel` (git-ignored; see `.env.example` for the documented
   knobs) with at least:

   ```bash
   APP_BASE_URL=https://<your-alias>.vercel.app
   ```

   then sync it to Vercel:

   ```bash
   npm run env:sync:vercel
   ```

   By default this only upserts the vars from `.env.vercel` and leaves any
   other project env vars untouched. Pass `--prune` to also remove vars that
   are no longer present in that file.

4. Deploy:

   ```bash
   npm run deploy -- --profile prod --target vercel
   ```

    This starts a production deploy, streams the Vercel upload/build logs,
    waits for the deployment to reach `READY`, and points the project's
    production domain at `APP_BASE_URL` (resolved from the shell env, then
    `.env.vercel`, then `.env`). Stale `<project>.vercel.app` aliases are
    removed so only the configured domain remains.

    The repo's `.vercelignore` also excludes large local-only directories such
    as `archive/`, `.worktrees/`, `node_modules/`, and `.vercel/` so they do
    not inflate upload time.

`vercel.json` sets the SvelteKit framework with `npm run build`. The synthesis
endpoint runs on the Node.js runtime with a 60s `maxDuration` to cover Edge TTS
latency, and the cache falls back to `/tmp/.tts` on Vercel's read-only
filesystem.

## Deployment (Cloudflare Workers)

Second target: `CF_WORKERS=1` selects `@sveltejs/adapter-cloudflare` (the
`sveltekit()` plugin in `vite.config.ts`). The backend is configuration, not
target identity:
`DATABASE_URL` keeps the Neon database, while `CLOUDFLARE_D1_DATABASE`
provisions and binds a D1 database the app reads through the `DB` binding.
The two are mutually exclusive — D1 mode forbids a synced `DATABASE_URL`,
because a Neon URL silently wins over the D1 binding.

```bash
npm run deploy -- --target cloudflare
```

Cloudflare-only values live in the git-ignored `.env.cloudflare`
(`CLOUDFLARE_PROJECT`, `CLOUDFLARE_ACCOUNT_ID`), overlaid on `.env.prod`;
sync with `npm run env:sync:cloudflare`. The live URL is the Pages
production hostname derived from `CLOUDFLARE_PROJECT` — no `APP_BASE_URL`
exists on this target.

Beyond the keys in `.env.cloudflare`, the deploy needs `CLOUDFLARE_API_TOKEN`
and, per `deploy.config.json`, `CLOUDFLARE_PROJECT` plus either
`DATABASE_URL` or `CLOUDFLARE_D1_DATABASE`. The D1 schema is applied by the
deploy flow (`scripts/apply-d1-schema.mjs`); the Neon schema is applied
separately with `npm run schema:apply`. Both apply only missing tables, so a
changed constraint or column requires a rebuild: `npm run schema:recreate --
--yes` (Postgres; needs `SCHEMA_NAME` and refuses `public`), deleting
`.data/dev.sqlite` (dev), or dropping the D1 tables before the deploy flow
reruns. See `.env.example` for all knobs.
