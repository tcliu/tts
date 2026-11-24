import path from 'node:path'
import adapterCloudflare from '@sveltejs/adapter-cloudflare'
import adapterVercel from '@sveltejs/adapter-vercel'
import { sveltekit } from '@sveltejs/kit/vite'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'

// Vite exposes only VITE_* to the client and never puts dotenv values into
// the server's process.env, but server code reads process.env directly.
// Fill missing keys from the dotenv files (`loadEnv` handles .env,
// .env.local, .env.[mode], .env.[mode].local precedence) for `vite dev`
// only; real environment always wins.
function loadDevEnv(mode: string) {
  const fileValues = loadEnv(mode, process.cwd(), '')
  for (const [key, value] of Object.entries(fileValues)) {
    if (process.env[key] === undefined) {
      process.env[key] = value
    }
  }
}

// Ignore only this checkout's worktrees root (sibling checkouts when running
// in the default worktree). Anchored to process.cwd() so `vite dev` inside a
// worktree keeps watching its own files: a `**/.worktrees/**` glob tests the
// whole absolute path and would match every file when the root itself lives
// under the worktrees root. `loadDevEnv` has loaded `.env.local` before the
// watcher calls this, so a relocatable WORKTREES_DIR is honored too.
function isWorktreesPath(id: string) {
  const configured = process.env.WORKTREES_DIR?.trim()
  const root = configured
    ? path.isAbsolute(configured)
      ? configured
      : path.join(process.cwd(), configured)
    : path.join(process.cwd(), '.worktrees')
  const prefix = root + path.sep
  const abs = path.isAbsolute(id) ? id : path.join(process.cwd(), id)
  return abs.startsWith(prefix)
}

// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore vitest projects typed via vitest/config but checked via vite types
export default defineConfig(async ({ command, mode }) => {
  if (command === 'serve' && mode === 'development') {
    loadDevEnv(mode)
  }
  // Second deploy target: `CF_WORKERS=1` selects the Cloudflare Workers adapter,
  // otherwise the Vercel adapter stays the default. Deploys run through
  // `scripts/deploy.mjs --target cloudflare`; the database backend is resolved
  // from config at runtime, not from the adapter.
  const useCloudflare = process.env.CF_WORKERS === '1'
  return {
    plugins: [
      sveltekit({
        adapter: useCloudflare ? adapterCloudflare() : adapterVercel({ runtime: 'nodejs24.x' }),
      }),
      tailwindcss(),
    ],
    // The shared surface ships Svelte sources, which the dependency scanner
    // cannot resolve through its virtual module ids (the scan aborts app-wide,
    // so pre-bundling is skipped). Excluding the package keeps Vite from
    // optimizing it on demand and full-reloading the page the first time a
    // lazily imported dialog mounts. Restoring pre-bundling needs the package to
    // publish JavaScript instead of `.svelte` sources.
    optimizeDeps: { exclude: ['@codepg/ui-lib'] },
    server: {
      watch: {
        ignored: [
          '**/.vercel/**',
          '**/.data/**',
          '**/.tmp/**',
          '**/.svelte-kit/**',
          '**/coverage/**',
          '**/.git/**',
          isWorktreesPath,
        ],
      },
    },
    test: {
      projects: [
        {
          extends: true,
          // Vitest runs the SSR transform pipeline, so `svelte` resolves to its
          // server entry and component mounting is unavailable. Scope the
          // browser export conditions to the client project only (Svelte's
          // testing guidance); the server project keeps the server entry, and
          // dev/build keep the framework's own resolution.
          resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined,
          test: {
            name: 'client',
            include: ['src/**/*.{test,spec}.{ts,js}'],
            exclude: [
              'src/lib/server/**/*.test.ts',
              'src/lib/server/**/*.spec.ts',
              'src/lib/doc-route-drawer.test.ts',
              'src/lib/speed-parity.test.ts',
              'src/lib/segmentation-parity.test.ts',
              'src/lib/theme-parity.test.ts',
              'src/lib/toolbar-ladder.test.ts',
              'src/routes/**/*.test.ts',
            ],
            environment: 'jsdom',
            globals: true,
            setupFiles: ['./src/test/vitest-setup.ts'],
          },
        },
        {
          extends: true,
          test: {
            name: 'server',
            include: [
              'src/lib/server/**/*.test.ts',
              'src/lib/server/**/*.spec.ts',
              'src/lib/doc-route-drawer.test.ts',
              'src/lib/theme-parity.test.ts',
              'src/lib/speed-parity.test.ts',
              'src/lib/segmentation-parity.test.ts',
              'src/lib/toolbar-ladder.test.ts',
            ],
            environment: 'node',
            globals: true,
          },
        },
        {
          extends: true,
          test: {
            // Route handlers exercise the real server modules (database,
            // sessions, logging, filesystem cache), so they run in node rather
            // than the client project's jsdom.
            name: 'routes',
            include: ['src/routes/**/*.test.ts'],
            environment: 'node',
            globals: true,
          },
        },
        {
          extends: true,
          test: {
            name: 'scripts',
            include: ['scripts/**/*.test.mjs'],
            environment: 'node',
            globals: true,
          },
        },
        {
          // Top-level integration/behavioral tests that exercise `scripts/`
          // modules and must run with the rest of the suite.
          extends: true,
          test: {
            name: 'test',
            include: ['test/**/*.test.{ts,mjs}'],
            environment: 'node',
            globals: true,
          },
        },
      ],
      coverage: {
        provider: 'v8',
        reportsDirectory: './coverage',
        reporter: ['text', 'json-summary', 'html'],
        all: true,
        // Gate the app-logic surface, including the route handlers (exercised by
        // the `routes` project); `.svelte` components are covered by e2e instead,
        // and the one-off operational scripts are excluded.
        thresholds: {
          lines: 54,
          statements: 51,
          functions: 55,
          branches: 45,
          'src/lib/playback/**': { lines: 72, statements: 69, functions: 82, branches: 57 },
          'src/lib/server/**': { lines: 62, statements: 60, functions: 68, branches: 56 },
          'src/lib/tts/**': { lines: 74, statements: 60, functions: 66, branches: 48 },
        },
        include: ['src/**/*.ts'],
        exclude: ['src/**/*.test.ts', 'src/test/**', 'src/app.d.ts', 'src/lib/icons/**'],
      },
    },
  }
})
