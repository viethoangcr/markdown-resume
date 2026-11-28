import type { H3Event } from 'h3'
import { createError, getCookie, getHeader, getMethod, getRequestURL } from 'h3'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import type { D1Database } from '@cloudflare/workers-types'

export interface CloudflareBindings {
  DB?: D1Database
  TEAM_DOMAIN?: string
  POLICY_AUD?: string
  DEV_USER_EMAIL?: string
  ALLOW_DEV_AUTH_BYPASS?: string
}

export interface AuthUser {
  email: string
  sub: string
}

export const MAX_RESUME_BYTES = 1_000_000
export const MAX_IMAGE_BYTES = 1_500_000 // Safely below D1's 2 MB max row size
export const MAX_VERSIONS_PER_RESUME = 20
export const VERSION_SNAPSHOT_MIN_INTERVAL_MS = 60_000
export const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
])

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>()

const getJwks = (teamDomain: string) => {
  const normalized = teamDomain.replace(/\/+$/, '')
  let jwks = jwksCache.get(normalized)
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`${normalized}/cdn-cgi/access/certs`))
    jwksCache.set(normalized, jwks)
  }
  return jwks
}

export const getCloudflareEnv = (event: H3Event): CloudflareBindings => {
  const cfEnv = (event.context.cloudflare as { env?: CloudflareBindings } | undefined)?.env
  if (cfEnv) return cfEnv
  return {
    TEAM_DOMAIN: process.env.TEAM_DOMAIN,
    POLICY_AUD: process.env.POLICY_AUD,
    DEV_USER_EMAIL: process.env.DEV_USER_EMAIL,
  }
}

export const getDb = (event: H3Event): D1Database => {
  const env = getCloudflareEnv(event)
  if (!env.DB) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Cloudflare D1 binding (DB) is not available',
    })
  }
  return env.DB
}

export const getAuthUser = (event: H3Event): AuthUser => {
  const user = event.context.authUser as AuthUser | undefined
  if (!user?.email) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Authenticated user context is missing',
    })
  }
  return user
}

export const getUserId = (event: H3Event): string => getAuthUser(event).email

export interface VerifyAccessOptions {
  jwksResolver?: Parameters<typeof jwtVerify>[1]
}

export const verifyAccessRequest = async (
  event: H3Event,
  options?: VerifyAccessOptions,
): Promise<AuthUser> => {
  const env = getCloudflareEnv(event)

  // Explicit local-only bypass when developing with `nuxt dev` + gitignored `.dev.vars`.
  // `import.meta.dev` is statically false in production builds, dead-code eliminating this block.
  if (import.meta.dev) {
    const devBypass = env.ALLOW_DEV_AUTH_BYPASS ?? process.env.ALLOW_DEV_AUTH_BYPASS
    if (devBypass === 'true') {
      const email = (env.DEV_USER_EMAIL || process.env.DEV_USER_EMAIL || 'dev@local').trim().toLowerCase()
      return {
        email,
        sub: `dev:${email}`,
      }
    }
  }

  const teamDomain = env.TEAM_DOMAIN?.replace(/\/+$/, '')
  const policyAud = env.POLICY_AUD?.trim()

  if (!teamDomain || !policyAud) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Cloudflare Access auth environment variables are not configured',
    })
  }

  const token = getHeader(event, 'cf-access-jwt-assertion') || getCookie(event, 'CF_Authorization')
  if (!token) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Missing Cloudflare Access authentication token',
    })
  }

  try {
    const jwks = options?.jwksResolver ?? getJwks(teamDomain)
    const { payload } = await jwtVerify(token, jwks, {
      issuer: teamDomain,
      audience: policyAud,
      algorithms: ['RS256'],
    })

    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : ''
    if (!email) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Authenticated token is missing an email identity',
      })
    }

    return {
      email,
      sub: typeof payload.sub === 'string' && payload.sub.trim() ? payload.sub.trim() : email,
    }
  }
  catch (err: unknown) {
    if (err && typeof err === 'object' && 'statusCode' in err) {
      throw err
    }
    throw createError({
      statusCode: 403,
      statusMessage: 'Invalid or expired Cloudflare Access token',
    })
  }
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export const assertSameOrigin = (event: H3Event): void => {
  const method = getMethod(event).toUpperCase()
  if (!MUTATING_METHODS.has(method)) return

  const secFetchSite = getHeader(event, 'sec-fetch-site')?.toLowerCase()
  const origin = getHeader(event, 'origin')

  // Fail closed when a mutating browser request omits both Origin and Sec-Fetch-Site
  if (!secFetchSite && !origin) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Missing Origin or Sec-Fetch-Site header on mutating request',
    })
  }

  if (secFetchSite && secFetchSite !== 'same-origin') {
    throw createError({
      statusCode: 403,
      statusMessage: 'Cross-site state-changing request rejected',
    })
  }

  if (origin) {
    let expectedOrigin: string
    try {
      expectedOrigin = getRequestURL(event).origin.toLowerCase()
    }
    catch {
      throw createError({
        statusCode: 403,
        statusMessage: 'Unable to determine expected request origin',
      })
    }

    try {
      const originUrl = new URL(origin)
      if (originUrl.origin.toLowerCase() !== expectedOrigin) {
        throw createError({
          statusCode: 403,
          statusMessage: 'Origin mismatch rejected',
        })
      }
    }
    catch (err: unknown) {
      if (err && typeof err === 'object' && 'statusCode' in err) throw err
      throw createError({
        statusCode: 403,
        statusMessage: 'Invalid Origin header',
      })
    }
  }
}

/**
 * Detect raster image MIME type from file magic bytes (server-side validation).
 * Returns null for unrecognized or disallowed formats (including SVG/HTML).
 */
export const detectImageMime = (bytes: Uint8Array): string | null => {
  if (bytes.byteLength < 12) return null

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89
    && bytes[1] === 0x50
    && bytes[2] === 0x4E
    && bytes[3] === 0x47
    && bytes[4] === 0x0D
    && bytes[5] === 0x0A
    && bytes[6] === 0x1A
    && bytes[7] === 0x0A
  ) {
    return 'image/png'
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
    return 'image/jpeg'
  }

  // GIF87a / GIF89a: 47 49 46 38 (37|39) 61
  if (
    bytes[0] === 0x47
    && bytes[1] === 0x49
    && bytes[2] === 0x46
    && bytes[3] === 0x38
    && (bytes[4] === 0x37 || bytes[4] === 0x39)
    && bytes[5] === 0x61
  ) {
    return 'image/gif'
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52
    && bytes[1] === 0x49
    && bytes[2] === 0x46
    && bytes[3] === 0x46
    && bytes[8] === 0x57
    && bytes[9] === 0x45
    && bytes[10] === 0x42
    && bytes[11] === 0x50
  ) {
    return 'image/webp'
  }

  return null
}

export const toUint8Array = (value: unknown): Uint8Array => {
  if (value instanceof Uint8Array) return value
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (Array.isArray(value)) return new Uint8Array(value as number[])
  throw new Error('Unexpected D1 BLOB payload type')
}

export const generateSecureImageId = (): string => {
  const bytes = new Uint8Array(6)
  crypto.getRandomValues(bytes)
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return `${Date.now()}_${hex}`
}

export const isSafeResumeId = (id: string): boolean => /^[a-zA-Z0-9_-]{1,64}$/.test(id)

export const isSafeImageId = (id: string): boolean => /^\d+_[a-z0-9]{4,32}$/i.test(id)

export const normalizeTimestamp = (value: unknown, fallback = String(Date.now())): string =>
  typeof value === 'string' && /^\d{1,20}$/.test(value) ? value : fallback
