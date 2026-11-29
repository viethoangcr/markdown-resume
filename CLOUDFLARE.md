# Cloudflare Workers + D1 Deployment Guide

This fork runs `junian/markdown-resume` as a private, multi-user authenticated resume workspace on **Cloudflare Workers + D1 + Cloudflare Access (Email OTP / Zero Trust)**.

No personal domains, emails, Cloudflare IDs, or secrets are committed to this public repository—all deployment and authentication settings are supplied via gitignored local `.env` / `.dev.vars` files or GitHub Environment secrets/variables.

## Architecture

- **Hosting**: Cloudflare Workers + Workers Static Assets (`wrangler.jsonc`, Nitro `cloudflare_module` preset) bound to your custom subdomain at deploy time (`workers_dev` and `preview_urls` disabled). The frontend is a client-rendered SPA served directly from Static Assets (`not_found_handling: single-page-application`), the Worker only runs for `/api/*` (`run_worker_first`), and `/about` plus `/privacy` (all locales) stay prerendered with SSR content at build time.
- **Database**: Cloudflare D1 (`migrations/0001_initial.sql`) storing per-user isolated resumes (`user_id` = normalized Access email), throttled automatic version history (`resume_versions`, up to 20 snapshots per resume), uploaded image BLOBs (up to 1.5 MB each, server-side PNG/JPEG/WebP/GIF magic-byte verified), and settings.
- **Security**:
  - Entire subdomain gated behind a Cloudflare Access Self-Hosted App with an Allow policy for your authorized users (e.g., Email OTP or identity provider).
  - Defense-in-depth JWT verification in `server/middleware/auth.ts` (`jose` RS256 verifying `Cf-Access-Jwt-Assertion` against your team JWKS and `POLICY_AUD`) plus per-user tenant isolation on every `/api/*` query and fail-closed same-origin CSRF checks on mutating requests.
  - "Erase All Data" in Settings clears local browser caches only; it never deletes cloud D1 data.

## Branching & Syncing Upstream Commits

- **`master`**: Fast-forward mirror of `upstream/master` (`junian/markdown-resume`). Never commit custom changes directly to `master`.
- **`prod`**: Deployment branch for your Cloudflare Workers instance. All custom feature/fix branches merge into `prod` via PR.

```bash
# Sync upstream/master -> master (fast-forward only) -> prod
git fetch upstream
git checkout master && git merge --ff-only upstream/master
git checkout prod
git merge master

# If pnpm-lock.yaml conflicts after upstream dependency updates:
git checkout --theirs pnpm-lock.yaml && corepack pnpm install
```

## How Local Development Works Without Cloudflare Infrastructure

Nothing in `nuxt dev` touches Cloudflare's network or your account:

- The `nitro-cloudflare-dev` module (added by `configs/cloudflare.ts`) boots a local `workerd`/Miniflare runtime from `wrangler.jsonc` and injects `event.context.cloudflare.env` into every Nitro request, so `getDb()` resolves a real D1 binding.
- That D1 database is a local SQLite file under `.wrangler/state/v3/d1`, created by `pnpm run db:migrate:local`. Migrations, queries and BLOBs behave like production, but only on disk.
- `@nuxt/content` uses the same `DB` binding, so content pages work offline.
- Cloudflare Access never runs locally. `server/utils/cloudflare.ts` honors `ALLOW_DEV_AUTH_BYPASS=true` from `.dev.vars` **only** under `import.meta.dev` and returns a synthetic `dev@local` user, so no JWT/JWKS verification happens.
- Images are streamed from the local D1 table by `/api/images/:id`; no R2 or CDN is involved.

`NUXT_PUBLIC_STORAGE_DRIVER` picks the data backend: `cloud` (default, D1 API) or `local` (upstream IndexedDB + Service Worker). In `local` mode resume/image data skips D1 entirely, while content still uses the emulated `DB` binding.

## Local Setup & Commands

1. Copy the example env files (both `.env` and `.dev.vars` are gitignored):
   ```bash
   cp .env.cloudflare.example .env
   cp .dev.vars.example .dev.vars
   ```
   Fill in your Cloudflare D1 UUID, custom domain, and Cloudflare Access settings in `.env` and `.dev.vars`.

2. Apply migrations and run locally:
   ```bash
   # Apply D1 migrations locally
   corepack pnpm run db:migrate:local

   # Start local dev server with emulated D1 bindings
   NUXT_TELEMETRY_DISABLED=1 corepack pnpm run dev

   # Run verification suite
   corepack pnpm run lint
   corepack pnpm run typecheck
   corepack pnpm run test
   corepack pnpm run build:cf

   # Manual remote deploy (reads `.env` to generate `.wrangler/wrangler.deploy.json`)
   corepack pnpm run db:migrate:remote
   corepack pnpm run deploy:cf
   ```

## GitHub Actions CI/CD (`.github/workflows/cloudflare-ci.yml`)

- Every PR and push to `prod` runs lint, typecheck, unit tests, local D1 migrations, Workers build, `pnpm audit --prod --audit-level=high`, and security/privacy guardrails (verifying `ALLOW_DEV_AUTH_BYPASS` is dead-code eliminated from `.output/server/`, no `.env`/`.dev.vars` committed, no personal IDs/secrets in `wrangler.jsonc`, `workers_dev: false`, Static Assets SPA routing with `/api/*` Worker-only invocation, and prerendered content pages that are not empty SPA shells).
- To enable automated deploys on pushes to `prod`, create a GitHub Environment named **`production`** with:
  - **Environment Variables**:
    - `SITE_URL`: e.g. `https://cv.example.com`
    - `CLOUDFLARE_WORKER_NAME`: e.g. `markdown-resume-cv` *(optional)*
    - `CLOUDFLARE_D1_DATABASE_NAME`: e.g. `markdown-resume-db` *(optional)*
  - **Environment Secrets**:
    - `CLOUDFLARE_ACCOUNT_ID`: your Cloudflare account ID
    - `CLOUDFLARE_D1_DATABASE_ID`: your Cloudflare D1 database UUID
    - `CLOUDFLARE_CUSTOM_DOMAIN`: e.g. `cv.example.com`
    - `TEAM_DOMAIN`: e.g. `https://<your-team>.cloudflareaccess.com`
    - `POLICY_AUD`: your Cloudflare Access application Audience (AUD) tag
    - `CLOUDFLARE_API_TOKEN`: custom Cloudflare API token with least-privilege permissions:
      - **Account → Workers Scripts: Edit**
      - **Account → D1: Edit**
      - **Zone → Workers Routes: Edit** (scoped only to your zone)
- Cloudflare secrets are injected **only** into the final Wrangler deploy/secret-sync step, never during `pnpm install` or `nuxt build`.
