# AGENTS — tts
Project-specific development conventions for the TTS web app.

## Agent progress

- For non-trivial tasks, follow `~/.agents/references/agent-progress.md` alongside the primary skill; trivial single-step edits skip it.

## Skill routing

- Trivial single-skill requests invoke the matching skill directly, without routing; route non-trivial, composite, or ambiguous requests through the `skill-routing` skill.
- Honor the selected skills' approval, verification, and scope constraints.

## File editing

- Edit with the smallest possible range: select only the lines that change and put their complete final content in the edit body; if an edit is rejected or the file changed since the last read, re-read the section and issue a new minimal edit rather than retrying.
- An `edit` rejection saying the body "restates" adjacent lines means unchanged
  context lines leaked into the body: shrink the range to exactly the lines
  that change and resend; do not retry the same payload.

## Read first
- Read the shared references applicable to the files being edited before
  editing, keeping pre-edit investigation within the read cap in `~/.agents/references/agent-progress.md`.
- Before `read` on a path not seen in prior tool output or a directory
  listing, run `glob` to confirm the path instead of guessing file names or
  worktree paths.
- If a `~/.agents/references/...` path does not exist, the config root is
  unconfigured on this machine (fresh clone): ask the user for the config-root
  path once and use it for the session instead of guessing.
- When reviewing completed work, follow the `review` skill and report
  findings with severity, location, rule, and fix.
- When a task is ambiguous about what to change or how to approach it, ask the
  user to clarify or present up to three concrete options before editing, to
  avoid unwanted changes.

## Architecture

- The project root hosts the browser app; `tts.mjs` stays in the repo as the
  behavioral reference for supported voices, speeds, segmentation, and playback
  flow. Segmentation/highlight parity between `tts.mjs` and `src/lib/tts/**` is
  guarded by `src/lib/segmentation-parity.test.ts` over a shared corpus; keep
  both implementations in step (the reference script exports its segmentation
  helpers behind a direct-execution guard so tests can import it).
- The shared UI primitives, icons, actions, and their generic modules arrive as
  the `@codepg/ui-lib` package, not as a vendored copy: import them by name
  (`@codepg/ui-lib/components/Button.svelte`) and keep only the app's own
  components under `src/lib/`. A shared fix belongs in the sibling `ui-lib`
  project, which republishes the package and the app then bumps; never fork a
  shared module here. That package also ships the shared global rules, so
  `src/styles.css` only imports its stylesheet and adds app tokens, and the
  app's i18n dictionary merges over the shared one through
  `src/lib/i18n.svelte.ts`.
- A contract the package owns internally (for example `TEXT_SIZE` ↔ the
  stylesheet's `@source inline` list) is tested in `ui-lib`; the app's suite
  tests app behavior plus the cross-boundary contract it depends on (theme ids ↔
  the package palettes).
- The generic `scripts/` helpers are still vendored from the sibling `ui-lib`
  project: sync them through the `unify` skill and port a fix back there in the
  same change; `ui-lib`'s parity gate fails otherwise.
- The app's own modules are imported through the `#lib/*` subpath alias
  (SvelteKit 3 removed `$lib`), declared twice: `imports` in `package.json` for
  the runtime and `paths` in `tsconfig.json` for the type layer. `paths` is not
  redundant — without it TypeScript only reaches the ambient `*.svelte`
  wildcard, so component props silently stop being checked. Specifiers carry
  the emitted extension (`#lib/foo.js`, `#lib/Foo.svelte`).
- SvelteKit configuration lives in the `sveltekit()` plugin in `vite.config.ts`
  (kit 3 no longer reads `svelte.config.js`); the `CF_WORKERS=1` dual-adapter
  switch is resolved inside the config function so a dotenv value is honored.
- Component attributes stay camelCase.
- Plain-text hints on the shared controls use the `tooltip` prop, rendered
  through the shared `Tooltip` component; a disabled `Button`'s tooltip rides
  its non-disabled wrapper (a disabled trigger fires no events), and rich
  positioned content keeps the `Tooltip` component too. App-private markup can
  still use the per-element `data-tip` engine (`use:tooltip`, the route layout's
  `#tip` box registered via `setTipBox`).
- Reuse this project's existing UI primitives and patterns when they fit,
  especially dialog, form, dropdown, editor, and icon components; do not build a
  parallel design system for equivalent controls. Every button is the shared
  `Button` component (icon-only through its `icon` snippet) per
  `~/.agents/references/ui-patterns.md` (Shared components), never a raw
  `<button>`; skin-carrying buttons keep raw markup per that reference's
  documented exceptions.
- Icons come from `@codepg/ui-lib/icons/*` like the other shared primitives; the
  app keeps no glyphs of its own. Import the glyph by name and reuse it instead
  of inlining an SVG; an icon inside a `Button`'s `icon` snippet carries no
  `size` because the button's box sizes it. Adding a glyph is a `ui-lib` change
  that arrives with the next package version.
- Do not read or reuse any archived web implementation under `archive/`; it is
  out of scope for this project.
- Apply code changes in a separate git branch and worktree under `.worktrees/`
  per the shared `git.md` worktree practice (branch `<type>/<change-name>`,
  path mirrors branch); create worktrees with
  `node scripts/create-worktree.mjs <branch>`, unless the user opts for the
  current worktree.
- Worktree deletion refuses targets with running processes (`findProcessesInPath`
  in `scripts/_worktrees.mjs` scans `/proc` cwds; unreadable status also
  refuses), because deleting under a live server half-removes the checkout. An
  explicit terminate-and-delete step (default No; `--kill` in
  `delete-worktrees.mjs`) stops guarding processes via shared
  `terminateProcessesInPath` (SIGTERM then SIGKILL on re-verified individual
  PIDs only, never the invoker's chain).
- Dev-server probe scripts matching by `GET /api/info` must require a string app identity; the catalog service itself answers 200 with an identity-less envelope and otherwise surfaces as null-identity noise.
- Z ladder: sticky content `z-10`, the drawer backdrop `z-30`, resize handles
  `z-40` (exception: they match the overlay tier so a demo's own
  overlay/backdrop cannot cover the frame handles and trap the pointer),
  overlays (drawer, dialogs, menus) `z-40`, dev tag `z-50` — keep overlays at or
  below `z-40` so the tag is never covered.
  Exception: the transient `use:tooltip` hint host uses the `--z-index-tooltip`
  token (45), above portalled `z-40` dialogs that paint after it in body
  order, still below the dev tag.
- Log server-side state-changing actions through `src/lib/server/logging` per
  `logging.md` (structured `ip=<ip> action=<action> ...`, `_start`/`_end` with
  `elapsed_ms` for async ops); never log secrets, tokens, or document contents.
  The line format is owned by the dependency-free
  `src/lib/server/log-format.mjs`, imported by both `src/lib/server/logging.ts`
  and `scripts/log-event.mjs`, so the server and CLI runtimes cannot drift.
- Validate required prod env at startup and fail fast on missing credentials.
- Authenticate via self-registration at `/login` with HMAC-signed `httpOnly`
  `sameSite=strict` sessions; normalize usernames/emails, hash with scrypt,
  and reject the admin username.
- Write Postgres-first schema in `sql/schema.sql`; it is idempotent only
  through `create table if not exists`, so a changed constraint or column
  reaches an existing database only by rebuilding it: `npm run schema:recreate
  -- --yes` (Postgres, needs `SCHEMA_NAME`, refuses `public`), deleting
  `.data/dev.sqlite` (dev), or dropping the D1 tables before the deploy flow
  reruns.
- Persist shared authentication throttles in the configured database, not
  process-local memory, so limits hold across serverless instances. Do not
  clear a shared IP failure bucket after an unrelated successful login.
- Resolve the client IP through `getRequestIp`, which always returns a non-empty
  string (`unknown` when the runtime cannot resolve one); never key a throttle or
  quota on a value that can be `null`/`''`, or the lookup silently misses and the
  limit fails open.
- Enforce authentication invariants in the domain model as well as HTTP routes:
  reject reserved identities and short passwords at `createUser`, and expose
  stable generic registration error codes so account existence cannot be
  enumerated.
- Enforce per-user document quotas on writes inside a transaction; enable
  SQLite foreign keys so development matches production ownership and cascade
  behavior.
- Expose as a managed property every numeric limit that gates a security,
  quota, or rate decision — rate-limit max/window, per-user quotas,
  synthesis/text caps, timeouts, login attempt max/window, and minimum
  password length — with file → environment → compiled default precedence,
  per `js-ts.md`. `app_active` (`APP_ACTIVE`) is the `/api/info` active
  opt-out a catalog scan honors. The property model lives in
  `src/lib/server/property-definitions.ts`, the file store in
  `src/lib/server/property-store.ts`, and resolution/validation/surface in
  `src/lib/server/admin-properties.ts`, per the shared `config-definitions`
  convention.
- Throwaway e2e accounts use `e2e_<purpose>_<timestamp>` usernames
  (`load_<purpose>_<timestamp>` for stress runs, which never target prod);
  machine rows are identifiable via `LIKE 'e2e\_%'` and must be deleted after
  the run.
- Treat the top-level language `code` as the written language; spoken variants
  are `aliases`, voice variants are the per-voice `group`.
- Temporary scratch files (plans, proposals, notes) go in `.tmp/` (plans in
  `.tmp/plans/`), never in source directories. In-progress feature requirements
  go in `.tmp/features/{feature-name}.md` as supplementary context only.

## UI behavior

- Keep responsive layout decisions in CSS (no JS `matchMedia` for initial
  layout) so the first paint is correct on mobile and desktop.
- Keep all focusable controls keyboard reachable, with explicit focus styles and
  accessible names for icon-only buttons. Keep non-interactive scroll wrappers
  out of the tab order (`tabindex="-1"` on overflow containers) so Tab lands
  only on interactive controls.
- Playback visibly highlights the current spoken word in the editor while
  keeping the native text selection intact; pointer range selection collapses
  to caret during playback but caret movement still seeks. A cached manual
  selection may scope the controls and Info panel before playback but must not
  pre-highlight until Play is clicked.
- Document navigation is reflected in the URL as `{base}/{docId}` and
  history-backed so Back/Forward moves between documents. The entries are
  created with a shallow `goto(url, { shallow: true, state: { docId } })` from
  `src/lib/document-history.ts`, never a raw `history.pushState`/
  `replaceState`, so the kit router's own history state stays consistent.
- All user-facing strings go through the context i18n store (`src/lib/i18n.svelte.ts`):
  components call `getI18nContext()` once and render `i18n.t('dotted.key')`;
  plain `.ts` helpers receive the store explicitly instead of calling
  `getContext`. Locale dictionaries are nested trees grouped by feature
  (`src/lib/locales/{en,zh-CN,zh-TW}.ts`): `en` defines the app's own key set
  and every other locale is typed `LocaleMessages<typeof en>`, so a missing key
  fails the build. Never re-declare a key the package's shared dictionary
  already defines — only define it, at the call site's locale, when the app's
  wording deliberately differs (with a one-line rationale beside it). Add each
  new app string to every locale (`en`, `zh-TW`, `zh-CN`).
  Keys are namespaced by area (`auth.signIn.failed`, `cache.clearAll`,
  `table.text`); `admin.*` stays flat because the server resolves those keys
  dynamically. `MessageKey` is the dotted-path union of the merged dictionary,
  so a shared key and an app key are both valid; the store factory/type are the
  generic `createAppI18n()`/`I18nStore`.
  Surface server failures as stable wire codes mapped to
  localized strings; never surface raw English literals or technical detail
  as user-facing errors. Locale persistence stays in the `tts:web-settings`
  blob owned by `use-settings` (`settings.locale` delegates to the store).
- The app shell fills the dynamic viewport with `h-dvh` (non-shrinking chrome,
  one flexible editor region); do not add `min-h-screen`, clip the shell with
  `overflow-hidden`, or chase mobile keyboard gaps — those differences are
  owned by the browser (see `cross-browser.md`).
- Defer editor focus with `tick()` whenever creating a new document changes
  drawer or dialog visibility; opening an existing document keeps
  drawer-owned focus.
- Never move focus away from the editor via preview toggles, drawer buttons,
  or list-collapse buttons.
- Settings dialog keeps a fixed outer size anchored to the Voices tab via the
  `BaseDialog` `heightVariant="xl"` preset with the Voices list scrolling
  internally.
- Text/number inputs use a single custom `focus-visible` treatment; Tab into a
  number input places the caret at the end instead of selecting the value.
- `BaseDialog` sheet mode and header menu bottom sheets share the phone-class
  threshold (container token `md`, 28rem, not the viewport breakpoint); dialog
  sizing is preset via `widthVariant`/`heightVariant` (or the `size`
  shorthand), never hardcoded `w-`/`h-`.
- Settings Voices tab uses aligned label + control-group rows, stacking below
  `sm`. Pin the documents drawer's docking to the `lg` breakpoint so docking
  and overlay-only dismissals (Escape, backdrop) derive from one docked state
  and cannot drift. Playback toolbar is a container-query ladder; recalibrate
  paired band tables together when thresholds change.
- AppShell pane slide in/out animates only for user-driven changes: the
  duration stays zero until the first pointer/key interaction, so the initial
  paint (including the docked pane that mounts once the container measures
  desktop) appears in place instead of sweeping in on page load.
- The top row's documents toggle is the standard bordered icon button, and the
  drawer's toolbar, search field, and rows share the header's `px-3` inset, so
  the toggle sits flush with the drawer content at every width with no negative
  margin.
- The documents route defaults its docked state on so the docked left pane is
  present in the server/first paint on desktop instead of appearing after
  hydration; a page-scoped `@media (max-width: 63.999rem)` guard hides that
  pre-measure docked pane below `lg` so a narrow first paint never shows the
  squeezed pane, and the `matchMedia` effect corrects the narrow case after
  mount.
- `/login` carries no form: unauthenticated visits redirect to the editor with
  `?login=1`, which auto-opens the sign-in dialog once (param stripped via
  `replaceState`, no navigation). Explicit sign-out lands on `/`; only expired
  sessions redirect to `/login`.
- Icon-only `Button` padding is derived from the row height
  (`padY + (line - glyph) / 2`), so its box matches the text row instead of a
  hand-copied constant; text buttons keep the `px`/`py` distinction. Each shape
  carries one `before:` hit-area expansion (`-inset-2` icon-only, `-inset-1.5`
  text), and the icon-only box floors at 44px under 28rem. `Menu` renders its
  trigger with the shared icon-only `Button`, so menu triggers inherit that box
  and hit area; never hand-pad them through `triggerClass`.
- Icons and buttons take the shared default size: a call site never restates
  the size step, and an icon inside a `Button`'s `icon` snippet carries no
  `size` because the button's box sizes the glyph. Per
  `~/.agents/references/ui-patterns.md` (Shared components).
- Dropdown/menu option panels show one shared hover/keyboard highlight; the
  committed value is `aria-selected`/`aria-checked` only. Panels hide only when
  their trigger is clipped or out of viewport after scroll, never on own-list
  scroll.
- Header language/theme menus keep the shared `Menu` component on all devices
  (bottom sheets on phone, never stacked inside a dialog: in-dialog dropdowns
  keep their anchored popover on all viewports).
- Dialogs containing `DataTable` keep a fixed outer height via the `BaseDialog`
  `height` preset with the table `fillHeight` filling the remaining space and
  pagination pinned; the dialog itself never scrolls.
- Keep pane/drawer horizontal gutters symmetric per `~/.agents/references/tailwind.md`
  (Symmetric gutters) and aligned with the shell `p-3` gutter.

## Theming

- Theme palettes live only in the package stylesheet as `[data-theme]` overrides
  of the Tailwind palette variables; do not add per-component theme conditionals
  or duplicate palette values locally. `src/styles.css` carries only app tokens
  (the playback-toolbar container rungs and the per-theme CodeMirror chrome).
- Ink on vivid accent fills uses the fixed `text-onaccent` token, never a
  remapped slate grade.
- Adding or renaming a theme means updating every sync point in one change;
  missed sync points silently fall back to the default palette.
- `@codepg/ui-lib` stays pinned to `0.4.2` until the theme roster migrates:
  0.4.3 replaces `sky`/`midnight` with `olive`/`graphite`/`plum`, so the app's
  theme ids (`use-settings`, `app.html`, and the menu) must move together.

## References

- Follow `~/.agents/references/svelte.md` for Svelte 5 runes and effect rules.
- Follow `~/.agents/references/svelte-i18n.md` for multilingual UI text via the context store (`getI18nContext`/`i18n.t`).
- Follow `~/.agents/references/js-ts.md` for module design with one-way dependency flow.
- Follow `~/.agents/references/tailwind.md` for literal utility classes and attribute-driven palette remapping.
- Follow `~/.agents/references/accessibility.md` for focus management, keyboard access, labels, and reduced motion.
- Follow `~/.agents/references/responsive-design.md` for breakpoints, touch targets, and overlay drawers.
- Follow `~/.agents/references/portals.md` for portal and overlay positioning, viewport clamping, and flip-when-crowded placement.
- Follow `~/.agents/references/ui-patterns.md` for dialogs, form dialogs, icons, comboboxes, and the two-arrow table sort pattern.
- Follow `~/.agents/references/api-client.md` for `snake_case` wire payloads and `camelCase`-at-the-boundary mapping.
- Follow `~/.agents/references/cross-browser.md` for browser-owned viewport and keyboard differences.
- Follow `~/.agents/references/logging.md` for server-side structured event logging.
- Follow `~/.agents/references/reliability.md` for state safety, async flows, and concurrency guards.
- Follow `~/.agents/references/verification.md` for lint, typecheck, and test validation tiering.
- Follow `~/.agents/references/sql.md` for SQL schema and query conventions.
- Follow `~/.agents/references/config-definitions.md` for the property definition model, resolution, validation, and admin surface.
- Follow `~/.agents/references/git.md` for commit message conventions and worktree isolation.

## Keeping references in sync

- When a code change establishes or revises a project-specific convention, update
  this `AGENTS.md` in the same change.
- When a code change establishes or revises a generic reusable convention, update
  the appropriate file under `$AI_CONFIG_DIR/references/` in the same change rather
  than duplicating it here.
- After a behavior-affecting change, invoke the `doc` skill to reconcile the managed docs (`README.md`, `ARCHITECTURE.md`, `docs/design.md`, `docs/spec.md`) in the same change, per `~/.agents/references/conventions-extraction.md` (Document roles).
- Shared reference files under `$AI_CONFIG_DIR/references/` must stay generic and
  implementation-agnostic: no project-specific paths, component names, routes, or
  internal identifiers. Put project-level details in this `AGENTS.md` instead.
- When recording a convention borrowed from a sibling project, describe only the rule and its content; never name the source project.
- This `AGENTS.md` holds project-specific *development conventions* — rules to
  follow when writing code — not feature descriptions or implementation
  narratives. Keep each bullet to the rule plus the briefest rationale;
  architecture detail belongs in `ARCHITECTURE.md` and user-facing behavior in
  `docs/design.md`.
- Offer `learn` on a correction, approval, or new convention per `~/.agents/references/learning-flow.md`, the single owner of the correction signals; do not restate them here.

## Quality checks

- Trivial non-behavioral edits (docs, comments, strings) need only a targeted
  check (e.g. `npm run check` or the single affected test).
- Run the full suite before finishing behavior-affecting changes or handing
  off a worktree:

```bash
npm run check
npm run build
npm test
```
- Measure unit coverage with `npm run test:coverage` (vitest v8 provider); use the summary as evidence for test-coverage findings, never as a percentage target.
- Run browser e2e with `npm run e2e` (Playwright smoke over the resolved dev port; reports land in `.tmp/e2e/`).
- e2e specs live one-per-flow under `e2e/`, with cross-flow helpers in
  `e2e/helpers.ts` rather than one growing `smoke.spec.ts`; keep test titles
  stable so `--grep` filters keep working. The suite warms the dev server through
  `e2e/global-setup.ts` (it waits for the editor), because Vite's first dependency
  optimization reloads the page and would otherwise fail the first spec.
- Route handler tests live beside the handler (`src/routes/**/*.test.ts`) and run
  in the `routes` vitest project under node; the route modules are part of the
  coverage surface, not an e2e-only exception.
