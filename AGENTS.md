# Agent Guide — Cloudflare Workers + D1 Fork of `markdown-resume`

This public fork of [`junian/markdown-resume`](https://github.com/junian/markdown-resume) runs as a private, authenticated resume workspace on **Cloudflare Workers + D1 + Cloudflare Access (Email OTP)**.

Read this file before making changes so you preserve security, public-repo privacy, and clean upstream merges.

---

## 1. Git Branching & Upstream Isolation Rules

- **Branches**:
  - `master`: mirrors `upstream/master` cleanly (`git merge --ff-only upstream/master`). **Never commit fork changes directly to `master`.**
  - `prod`: production deployment branch. All custom changes land in `prod` via Pull Request, and upstream updates sync `upstream/master → master → prod`.
- **Isolation principle**: Keep fork logic in dedicated files (`server/`, `migrations/`, `configs/cloudflare.ts`, `scripts/cf-deploy-config.mjs`, `wrangler.jsonc`, `app/utils/cloudStorage.ts`, `.github/workflows/cloudflare-ci.yml`, `.env.cloudflare.example`, `.dev.vars.example`, `CLOUDFLARE.md`, `AGENTS.md`). Avoid unnecessary edits to upstream files.
- **Public repo privacy rule**: **Never commit** personal domains, emails, Cloudflare Account IDs, D1 UUIDs, Zero Trust team domains, Access `POLICY_AUD` tags, API tokens, `.env`, or `.dev.vars`. All deployment and auth config comes from local gitignored `.env`/`.dev.vars` or GitHub Environment `production` secrets/variables.
- **Syncing upstream commits**:
  ```bash
  git fetch upstream
  git checkout master && git merge --ff-only upstream/master
  git checkout prod
  git merge master

  # If pnpm-lock.yaml conflicts after upstream dependency updates:
  # 1. Make sure the merged package.json still lists the fork deps
  #    (jose, wrangler, @cloudflare/workers-types, nitro-cloudflare-dev, h3).
  # 2. Taking upstream's lock is only safe because the next step re-adds them.
  git checkout --theirs pnpm-lock.yaml && corepack pnpm install
  ```

---

## 2. What Changed vs. `upstream/master`

### Fork-Only Files (zero upstream merge-conflict surface)
- `wrangler.jsonc` — Generic public Workers + Static Assets config (`workers_dev: false`, `preview_urls: false`, SPA `not_found_handling` + `run_worker_first: ["/api", "/api/*"]`, placeholder D1 `database_id`, observability logs + traces). No personal routes, IDs, or secrets.
- `scripts/cf-deploy-config.mjs` — Generates gitignored `.wrangler/wrangler.deploy.json` at deploy time from `wrangler.jsonc` + env vars (`.env` locally or GitHub Environment secrets in CI).
- `configs/cloudflare.ts` — `withCloudflare(config)` wrapper applying `nitro-cloudflare-dev`, client-only (`ssr: false`) app routes, prerendered SSR `/about` & `/privacy` route rules (all locales), `@nuxt/content` D1 adapter, Nitro `cloudflare_module` preset, Vite `define` for `NUXT_PUBLIC_SITE_URL` / `NUXT_APP_BASE_URL`, and `pwa.workbox` overrides (`navigateFallback: null` and excluding `html` from `globPatterns` so document navigations always reach Cloudflare Access).
- `migrations/0001_initial.sql` — D1 SQLite schema (`resumes`, `resume_versions`, `images`, `settings`) with per-user `user_id` composite primary keys and indexes for multi-user tenant isolation.
- `server/utils/cloudflare.ts` & `server/utils/cloudflare.test.ts` — Typed D1 binding helpers, `jose` RS256 Cloudflare Access JWT verification, fail-closed same-origin CSRF checks, magic-byte image MIME sniffing, ID/timestamp validators, and unit tests.
- `server/middleware/auth.ts` — Protects all `/api/*` routes with Access JWT auth, same-origin CSRF enforcement, `X-Content-Type-Options: nosniff`, and default `Cache-Control: private, no-store`.
- `server/api/resumes/*` — `index.get.ts`, `[id].get.ts`, `[id].put.ts` (1 MB cap + 60s-throttled snapshots into `resume_versions`, capped at 20 versions/resume), `[id].delete.ts` (soft-delete via `deleted_at`), `[id]/versions.get.ts`, `import.post.ts` (validated batch upsert, max 100 items).
- `server/api/images/*` — `index.get.ts`, `index.post.ts` (max 1.5 MB safely under D1's 2 MB row limit, server-side PNG/JPEG/GIF/WebP magic-byte check, SVG rejected), `[id].get.ts` (binary stream with `Content-Security-Policy: default-src 'none'; sandbox` and `Cache-Control: private, max-age=3600`), `[id].delete.ts`.
- `server/api/[...path].ts` & `server/api/index.ts` — JSON 404 for unknown `/api` and `/api/*` paths so they never fall through to the SPA renderer.
- `app/utils/cloudStorage.ts` — Frontend `fetch` client (`redirect: 'manual'`, `credentials: 'same-origin'`) for all `/api/*` calls, reloading the page once when Cloudflare Access returns an expired-session redirect (`opaqueredirect`) or `401`.
- `app/utils/storage/*` — Swappable persistence drivers. `resumeStore.ts` / `imageStore.ts` each implement a `local` (upstream IndexedDB) and `cloud` (D1 API) backend; `index.ts` picks one from `NUXT_PUBLIC_STORAGE_DRIVER` (`cloud` default, `local` for upstream parity).
- `.github/workflows/cloudflare-ci.yml` — Hardened CI/CD workflow for branch `prod` (leaves upstream's `master` GitHub Pages workflow untouched).
- `.env.cloudflare.example`, `.dev.vars.example`, `CLOUDFLARE.md`, `AGENTS.md` — Placeholder templates and docs.

### Minimally Touched Upstream Files (and why each edit is needed)
- `nuxt.config.ts` (+3/-2 lines) — Wraps `defineNuxtConfig(withCloudflare({ ... }))`; both `configs/pwa.ts` and `configs/siteConfig.ts` stay **100% upstream-identical**.
- `app/utils/database.ts` — Keeps upstream resume business logic; only the persistence primitives (`getStorage`, `saveResume`, delete/duplicate/rename/import writes) delegate to `resumeStore()`. Keeps `if (!isClient) return false` in `switchResume` (no unauthenticated SSR fetches) and `clearResumeStorage()` clearing local IndexedDB only.
- `app/utils/imageDatabase.ts` — Thin wrapper over `imageStore()`; URL scheme, sorting, inline-on-export and delete semantics come from the active driver. Keeps `clearImageStorage()` local-only.
- `app/components/images/ImageUpload.vue` — Restricts `accept` to `image/png,image/jpeg,image/webp,image/gif` (max 1.5 MB) and surfaces upload error toasts.
- `app/components/shared/MainSidebar.vue` — Removes the upstream `LINKS` section and appends a **Sign out** item (`to: '/cdn-cgi/access/logout', external: true`).
- `public/sw-images.js` — Lets `/api/*` pass through untouched and falls back to `/api/images/<id>` for legacy `./images/<id>` URLs missing from local IndexedDB.
- `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` — Adds `jose` (dep), `wrangler`, `@cloudflare/workers-types`, `nitro-cloudflare-dev`, `h3` (devDeps), `workerd: true` in `allowBuilds`, and Cloudflare scripts grouped at the bottom of `"scripts"`.
- `vitest.config.ts` — Includes `server/**/*.test.ts`.
- `.gitignore` — Ignores `.wrangler`, `.env`, `.env.*`, `.dev.vars`, `.dev.vars.*`, `worker-configuration.d.ts` (allowing only `*.example` templates).

---

## 3. Security & Runtime Invariants (Do Not Break)

1. **Zero secrets/PII in git**: Keep `wrangler.jsonc` generic (placeholder UUID, no `routes`, no Access `vars`). Pass `TEAM_DOMAIN` and `POLICY_AUD` as Worker secrets, and D1/domain config via `.env` / GitHub Environment `production`.
2. **Production dev-bypass elimination**: `ALLOW_DEV_AUTH_BYPASS` must stay strictly inside `if (import.meta.dev)` in `server/utils/cloudflare.ts` so Vite/Nitro dead-code eliminates it from `.output/server/`. CI fails if `ALLOW_DEV_AUTH_BYPASS` appears in `.output/server/` (excluding `*.map`).
3. **No Access bypass routes**: Keep `"workers_dev": false` and `"preview_urls": false` in `wrangler.jsonc`.
4. **No PWA `navigateFallback` on Workers SSR**: Keep `pwa.workbox.navigateFallback: null` in `configs/cloudflare.ts`.
5. **External logout link**: Keep `external: true` on the Sign out item in `MainSidebar.vue`.
6. **Fail-closed CSRF & strict image handling**: Keep fail-closed `assertSameOrigin` (full origin scheme+host match, `Sec-Fetch-Site: same-origin`), RS256 pinning in `jwtVerify`, server-side magic-byte MIME validation (no SVG uploads), and `Cache-Control: private, no-store` default on `/api/*`.
7. **D1 row size limit**: D1 enforces a 2 MB max row/BLOB size; keep `MAX_IMAGE_BYTES = 1_500_000` and `MAX_RESUME_BYTES = 1_000_000`.
8. **Settings "Erase All Data"**: Must only clear local browser caches/preferences, never wipe cloud D1 tables.
9. **Storage driver parity**: `local` mode must stay behavior-compatible with upstream (IndexedDB + Service Worker image URLs). Never hard-code `/api/` storage calls in components — go through `app/utils/database.ts` / `app/utils/imageDatabase.ts`.
10. **Static Assets SPA + API-only Worker**: Keep app routes client-rendered (`ssr: false`, empty `.output/public/index.html` shell), content pages prerendered with SSR (`ssr: true`), `assets.not_found_handling: single-page-application`, and `assets.run_worker_first` limited to `/api` and `/api/*`. CI asserts these in `wrangler.jsonc` and the build output.

---

## 4. Local Development & Verification Commands

Use `corepack pnpm` and `NUXT_TELEMETRY_DISABLED=1`:

```bash
# 1. Apply local D1 schema (stored in .wrangler/state/v3/d1)
corepack pnpm run db:migrate:local

# 2. Start local dev server with live local D1 bindings (.dev.vars bypass active only in dev)
NUXT_TELEMETRY_DISABLED=1 corepack pnpm run dev

# 3. Full pre-commit / CI verification suite
NUXT_TELEMETRY_DISABLED=1 CI=true corepack pnpm run lint
NUXT_TELEMETRY_DISABLED=1 CI=true corepack pnpm run typecheck
corepack pnpm run test
NUXT_TELEMETRY_DISABLED=1 CI=true corepack pnpm run build:cf

# 4. Test deploy config generation locally (reads gitignored `.env`, writes `.wrangler/wrangler.deploy.json`)
corepack pnpm run cf:config
```

### Storage modes

`NUXT_PUBLIC_STORAGE_DRIVER` selects the persistence backend at runtime:

- `cloud` (default) — resumes and images go through authenticated `/api/*` to D1.
- `local` — upstream IndexedDB behavior, images served by `public/sw-images.js`. Use it to compare against upstream or to work on UI without touching D1: `NUXT_PUBLIC_STORAGE_DRIVER=local corepack pnpm run dev`.

Neither mode needs a Cloudflare account locally; see `CLOUDFLARE.md` for how `nitro-cloudflare-dev` emulates the bindings.
