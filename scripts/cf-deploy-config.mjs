#!/usr/bin/env node
/**
 * Generates a gitignored Wrangler deploy config at `.wrangler/wrangler.deploy.json`
 * from the generic public `wrangler.jsonc` + environment variables (local `.env` or CI secrets).
 *
 * Keeps personal domains, D1 UUIDs, and Cloudflare Access settings completely out of git.
 */
import fs from 'node:fs'
import path from 'node:path'

const rootDir = process.cwd()
const envFile = path.join(rootDir, '.env')

if (fs.existsSync(envFile)) {
  const lines = fs.readFileSync(envFile, 'utf8').split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIndex = trimmed.indexOf('=')
    if (eqIndex <= 0) continue
    const key = trimmed.slice(0, eqIndex).trim()
    let value = trimmed.slice(eqIndex + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith('\'') && value.endsWith('\''))
    ) {
      value = value.slice(1, -1)
    }
    if (process.env[key] === undefined) {
      process.env[key] = value
    }
  }
}

const databaseId = process.env.CLOUDFLARE_D1_DATABASE_ID?.trim()
const customDomain = process.env.CLOUDFLARE_CUSTOM_DOMAIN?.trim()
const workerName = process.env.CLOUDFLARE_WORKER_NAME?.trim()
const databaseName = process.env.CLOUDFLARE_D1_DATABASE_NAME?.trim()

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
if (!databaseId || databaseId === '00000000-0000-0000-0000-000000000000' || !uuidRegex.test(databaseId)) {
  console.error('Error: CLOUDFLARE_D1_DATABASE_ID must be set to your Cloudflare D1 database UUID.')
  process.exit(1)
}

if (!customDomain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(customDomain)) {
  console.error('Error: CLOUDFLARE_CUSTOM_DOMAIN must be set to a valid hostname (e.g. cv.example.com).')
  process.exit(1)
}

const raw = fs
  .readFileSync(path.join(rootDir, 'wrangler.jsonc'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
const config = JSON.parse(raw)

// Adjust relative paths because output config lives in `.wrangler/wrangler.deploy.json`
config.main = '../.output/server/index.mjs'
config.assets = {
  ...config.assets,
  directory: '../.output/public',
}
if (workerName) {
  config.name = workerName
}
config.routes = [{ pattern: customDomain, custom_domain: true }]
config.d1_databases = [
  {
    ...config.d1_databases[0],
    database_name: databaseName || config.d1_databases[0].database_name,
    database_id: databaseId,
    migrations_dir: '../migrations',
  },
]
config.vars = {
  NUXT_PUBLIC_SITE_URL: process.env.NUXT_PUBLIC_SITE_URL || `https://${customDomain}`,
  NUXT_APP_BASE_URL: process.env.NUXT_APP_BASE_URL || '/',
}

const outDir = path.join(rootDir, '.wrangler')
fs.mkdirSync(outDir, { recursive: true })
const outPath = path.join(outDir, 'wrangler.deploy.json')
fs.writeFileSync(outPath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 })
console.log(`Generated ${path.relative(rootDir, outPath)} for ${config.name}`)
