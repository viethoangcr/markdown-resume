import type { NuxtConfig } from 'nuxt/schema'

const CONTENT_PRERENDER_RULES = {
  '/about': { prerender: true, ssr: true },
  '/privacy': { prerender: true, ssr: true },
  '/en/about': { prerender: true, ssr: true },
  '/en/privacy': { prerender: true, ssr: true },
  '/id/about': { prerender: true, ssr: true },
  '/id/privacy': { prerender: true, ssr: true },
  '/sp/about': { prerender: true, ssr: true },
  '/sp/privacy': { prerender: true, ssr: true },
  '/zh-cn/about': { prerender: true, ssr: true },
  '/zh-cn/privacy': { prerender: true, ssr: true },
} as const

/**
 * Applies Cloudflare Workers + D1 + SSR PWA overrides on top of upstream's
 * Nuxt config so `nuxt.config.ts`, `configs/pwa.ts`, and `configs/siteConfig.ts`
 * stay clean for upstream merges with zero personal values committed.
 */
export const withCloudflare = (config: NuxtConfig): NuxtConfig => {
  const existingModules = config.modules ?? []
  const existingPrerenderRoutes = config.nitro?.prerender?.routes ?? []
  const existingPwa = config.pwa && typeof config.pwa === 'object' ? config.pwa : undefined
  const siteUrl = process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000'
  const baseUrl = process.env.NUXT_APP_BASE_URL || '/'

  return {
    ...config,
    modules: ['nitro-cloudflare-dev', ...existingModules],
    scripts: {
      // Disable upstream Google Analytics (`googletagmanager.com/gtag/js`) in the private fork.
      registry: {
        googleAnalytics: false,
      },
    },
    experimental: {
      ...config.experimental,
      // Disable `_payload.json` extraction/prefetching (`crossorigin="anonymous"` fails behind Cloudflare Access).
      payloadExtraction: false,
    },
    content: {
      ...config.content,
      database: {
        type: 'd1',
        bindingName: 'DB',
      },
    },
    routeRules: {
      ...config.routeRules,
      // The authenticated app is a client-rendered SPA served straight from
      // Workers Static Assets; only `/api/*` requests reach the Worker.
      '/**': { ssr: false },
      ...CONTENT_PRERENDER_RULES,
    },
    nitro: {
      ...config.nitro,
      preset: process.env.NITRO_PRESET || 'cloudflare_module',
      prerender: {
        ...config.nitro?.prerender,
        // `/` produces the SPA shell (`index.html`) used as the Static Assets
        // `single-page-application` fallback; content pages stay prerendered.
        routes: [...new Set([...existingPrerenderRoutes, '/', '/about', '/privacy'])],
      },
    },
    vite: {
      ...config.vite,
      define: {
        ...config.vite?.define,
        // Inject site URL & base URL into client bundles so upstream `configs/siteConfig.ts`
        // does not need to be edited with personal deployment defaults.
        'process.env.NUXT_PUBLIC_SITE_URL': JSON.stringify(siteUrl),
        'process.env.NUXT_APP_BASE_URL': JSON.stringify(baseUrl),
      },
    },
    runtimeConfig: {
      ...config.runtimeConfig,
      public: {
        ...config.runtimeConfig?.public,
        // `local` keeps upstream IndexedDB storage; `cloud` uses the D1 API.
        storageDriver: process.env.NUXT_PUBLIC_STORAGE_DRIVER || 'cloud',
      },
    },
    pwa: existingPwa
      ? {
          ...existingPwa,
          workbox: {
            ...existingPwa.workbox,
            // Exclude HTML documents from precaching and disable SPA navigateFallback so
            // document navigations and reloads always reach Cloudflare Access instead of
            // serving a stale cached shell when the session has expired.
            globPatterns: ['**/*.{js,css,otf,ttf,woff2,png,svg}'],
            navigateFallback: null,
          },
        }
      : config.pwa,
  }
}
