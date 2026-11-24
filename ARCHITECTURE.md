# Architecture — TTS web app

This document describes how the code is organized so you can navigate and
trace behavior quickly. For what the system does and the contracts it obeys,
see `docs/spec.md`; for what the user sees and does, see `docs/design.md`;
for how to write code in this project, see `AGENTS.md`.

## Stack

- **Svelte 5** (runes) + **SvelteKit** (routing, server endpoints)
- **Tailwind CSS v4** (utility-first styling, theme via CSS variable overrides)
- **CodeMirror 6** (editor)
- **Vercel** deployment by default (`@sveltejs/adapter-vercel`, Node.js runtime), or **Cloudflare Workers** (`@sveltejs/adapter-cloudflare`, selected by `CF_WORKERS=1`)

## Project structure

```
tts/
├── src/
│   ├── app.html                  # HTML shell, pre-paint theme script
│   ├── styles.css                # Package-style import + app tokens (toolbar rungs, CodeMirror chrome)
│   ├── routes/
│   │   ├── +layout.svelte        # Root layout (renders children + dev tag)
│   │   ├── +layout.server.ts     # Passes DEV_TAG env and current user to layout
│   │   ├── [[docId]]/
│   │   │   └── +page.svelte      # Single page — thin orchestration layer
│   │   ├── admin/
│   │   │   ├── +layout.svelte    # Admin shell: header, tabs (thin orchestration)
│   │   │   ├── +layout.server.ts # Redirects to /login without an admin session
│   │   │   ├── +page.svelte      # Route placeholder (content via layout tabs)
│   │   │   ├── properties/+page.svelte
│   │   │   └── synthesis-cache/+page.svelte
│   │   └── api/
│   │       ├── admin/            # Session, login, logout, properties, synthesis-cache
│   │       ├── auth/             # Register, login, session, logout (users + admin)
│   │       ├── info/             # GET identity + branch (scanner/port discovery)
│   │       ├── documents/        # GET/PUT/DELETE per-user documents
│   │       └── tts/synthesize/
│   │           └── +server.ts    # POST endpoint — validation, caching, TTS
│   └── lib/
│       ├── use-*.svelte.ts       # Composable factories (domain state)
│       ├── components/           # The app's own presentational components
│       ├── playback/             # Playback engine internals
│       ├── server/               # Server-only modules (edge-tts, cache)
│       ├── metadata/             # Info panel row builders
│       ├── document-editor/      # Editor helpers (draft names, navigation gating)
│       ├── tts/                  # Language detection, segmentation
│       ├── synthesis-cache/      # Cache export helpers (voice, audio bounds, index template)
│       ├── actions/              # App-private DOM actions (the per-element tooltip engine)
│       ├── locales/              # The app's own UI strings (en, zh-TW, zh-CN); shared keys come from the package
│       ├── i18n.svelte.ts        # The app's store over the package's shared one
│       ├── page/                 # Page-level helpers (chips, toolbar, theme menu, page composables)
│       └── reference-languages.json  # Written/spoken language + voice data
├── tts.mjs                       # Reference script (voices, speeds, segmentation)
└── docs/
    ├── design.md                 # User-facing behavior
    └── spec.md                   # Behavioral contracts, API specs, constraints
```

## The shared surface arrives as a package

The shared UI surface is not vendored here: it is the `@codepg/ui-lib`
package, installed from npm like any other dependency — a release is published
from the sibling `ui-lib` project and this app bumps the version. A component
is imported by name — `@codepg/ui-lib/components/Button.svelte` — and only the
app's own components stay under `src/lib/components/`.

Three consequences shape the app's code:

- **The i18n store** — the app keeps `src/lib/i18n.svelte.ts`, a thin adapter
  over the package's store: its own dictionary merges *deeply* over the shared
  one (a shallow merge would drop the shared keys inside a group the app also
  defines), and the app sets that store through the package's
  `setI18nContext`. The store's key union covers both dictionaries, so a
  shared component's key and the app's own key are both valid. The app's
  locales carry only the app's own strings; a key the package defines is not
  re-declared here.
- **The stylesheet** — `src/styles.css` imports the package's stylesheet, which
  carries the Tailwind entry, the shared tokens, the palettes, and the shared
  global rules; the app adds only its own tokens (the playback-toolbar
  container rungs and the per-theme CodeMirror chrome).
- **The version** — the package is a snapshot: after a change to the shared
  surface, publish it from `ui-lib` and bump the dependency here, which
  installs the new version.

The generic `scripts/` helpers are the exception: they are still vendored from
`ui-lib` and kept byte-identical by its parity gate.

## Entry points to trace

1. **`src/routes/[[docId]]/+page.svelte`** — the single page component. It
   instantiates all composables and wires them to view components. Read this
   first to see what state exists and how it connects.

2. **Composable factories** (`src/lib/use-*.svelte.ts`) — own all domain state:
   - `use-playback.svelte.ts` → playback engine
   - `use-metadata.svelte.ts` → Info panel rows
   - `use-settings.svelte.ts` → preferences, theme, voice resolution
   - `use-documents.svelte.ts` → localStorage document store
   - `use-document-editor.svelte.ts` → current doc, dirty state, dialog flows
   - `use-synthesis-cache.svelte.ts` → cache stats, clear flows
   - `admin-client.ts` → session-aware fetch client for `/api/admin/*`
     (`snake_case` at the wire, `camelCase` at the boundary)
   - `use-admin-auth.svelte.ts`, `use-admin-presence.svelte.ts`,
     `use-admin-properties.svelte.ts`, `use-admin-synthesis-cache.svelte.ts`
     → admin login/session, editor presence flag, properties,
     server cache management

3. **`src/lib/playback/engine.ts`** — the core playback loop (segment
   sequencing, voice-switch remap, caching logic).

4. **`src/lib/tts-client.ts`** — synthesis API client with LRU cache.

5. **`src/lib/server/edge-tts.ts`** — server-side WebSocket TTS client;
   `src/lib/server/edge-drm.ts` builds the current v2 `Sec-MS-GEC` token and
   MUID cookie the Edge read-aloud endpoint requires.

6. **`src/lib/server/admin-auth.ts`** — admin credentials, HMAC session
  tokens, and the database-backed per-IP login-attempt window.
7. **`src/lib/server/admin-properties.ts`** — file-backed application
  properties with env override precedence.
8. **`src/lib/server/users.ts` + `user-auth.ts`** — user accounts and HMAC
  user-session tokens; `hooks.server.ts` resolves `event.locals.user`.
9. **`src/lib/server/documents.ts`** — per-user document rows (`user_documents`)
   in the configured SQLite/Neon/D1 backend behind `GET`/`PUT`/`DELETE /api/documents`.

The development backend is SQLite and applies `sql/schema.sql` on boot. Production
is Neon selected through `DATABASE_URL`, or D1 when a D1 binding is present and no
`DATABASE_URL` is configured; `src/lib/server/db/` owns backend resolution (one file
per provider), the SQLite and D1 statements share one dependency-free translator
(`src/lib/sql-rewrite.mjs`), and `hooks.server.ts` feeds it the platform bindings. The `Db`
contract also carries the backend `kind`, so a caller that needs engine-specific
SQL (the document quota's per-user lock) states it once instead of inferring it. The deploy flow
resolves the same backend from configuration (`scripts/_deploy/backend.mjs`), never
from the target. Production schema changes are applied explicitly with
`npm run schema:apply` (Neon) or by the Cloudflare deploy flow (D1), never during
request startup. Both only create missing tables, so a changed constraint or
column is applied by rebuilding: `npm run schema:recreate` (Neon), deleting the
dev SQLite file, or dropping the D1 tables before the deploy flow reruns.
SQLite foreign-key enforcement is enabled to match Neon.

## Layering

The app follows a strict dependency direction:

```
Route (+page.svelte)
  │  wires
  ▼
Composable factories (use-*.svelte.ts)
  │  own state, call
  ▼
Engines / clients (playback/engine.ts, tts-client.ts, metadata/rows.ts)
  │  call
  ▼
Server endpoints (+server.ts) ──► edge-tts.ts, server/tts-cache.ts
```

- **Routes** are thin orchestration — they instantiate composables and bind
  them to components. They contain no domain logic.
- **Composables** own reactive state and orchestrate engines. They are the
  only place where cross-domain coordination happens (e.g. playback notifying
  metadata).
- **Engines/clients** are non-reactive modules that perform work (playback
  timing, API calls, row building).
- **Server endpoints** handle HTTP concerns (validation, rate limiting,
  caching headers) and delegate to `edge-tts.ts` for synthesis.

## Key patterns

- **Composable factories** — `useXxx()` functions returning reactive state
  via Svelte 5 runes. Each owns one domain concern. They accept dependencies
  (settings, editor ref) as arguments to avoid circular imports.
- **Thin routes** — `+page.svelte` is mostly declarative markup; all logic
  lives in composables and `page/` helpers.
- **Shell-owned drawers** — `AppShell.svelte` renders the left/right panes,
  their splitter, the floating backdrop, and Escape/backdrop dismissal, while
  the route supplies pane content plus `mode`/`open`/`onOpenChange`. The
  documents drawer is the left pane, so it carries no positioning or dismissal
  logic of its own.
- **Server/client boundary** — two unauthenticated network boundaries exist:
  the synthesis API (client `tts-client.ts` → `POST /api/tts/synthesize`,
  validated, Edge TTS) and the catalog identity endpoint
  (`GET /api/info`: app identity + serving branch + `active` opt-out for the
  scanner and e2e port discovery). The admin client (`admin-client.ts`) talks to
  `/api/admin/*` under a session cookie.
- **Theme system** — themes are CSS variable overrides in the `@codepg/ui-lib`
  stylesheet under `[data-theme='…']`; `src/styles.css` imports that sheet and
  adds only app tokens (the toolbar container rungs and the CodeMirror chrome).
  A pre-paint inline script in `app.html` applies the stored theme before first
  paint.
- **Reference data** — `tts.mjs` and `src/lib/reference-languages.json` are the
  source of truth for voices, speeds, and segmentation rules. The app
  mirrors their behavior.
- **Playback timing coordinates** — every `TtsBoundary.at` is media-absolute:
  it is measured from the start of the segment audio and therefore includes
  the leading silence up to `spokenStart`. Resume/start times (`startAt`,
  `session.resumeTime`) and the `at` argument of `updateHighlightForPosition`
  are spoken-relative (measured from `spokenStart`). The bases are converted
  only at the boundaries: spoken→media in `charOffsetAtPosition`,
  `getHighlightRangeForPosition`, and the audio seek in `playAudioBlob`;
  media→spoken in `locateCaretBoundaryAtOrBefore`,
  `locateBoundaryStartWithinOrBefore`, and `startAtForCharOffset`. The raw
  `activeBoundaryAt` and `activeHighlightRange` helpers always take
  media-absolute times. Mixing the two bases double-counts the leading
  silence, which either skips the first spoken word on seek or highlights the
  wrong one.
