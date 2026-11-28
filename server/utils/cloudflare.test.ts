import { beforeAll, describe, expect, it } from 'vitest'
import type { H3Event } from 'h3'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import {
  assertSameOrigin,
  detectImageMime,
  generateSecureImageId,
  getUserId,
  isSafeImageId,
  isSafeResumeId,
  normalizeTimestamp,
  toUint8Array,
  verifyAccessRequest,
} from './cloudflare'

const mockEvent = (options: {
  method?: string
  url?: string
  headers?: Record<string, string>
  env?: Record<string, unknown>
} = {}): H3Event => {
  const headers = Object.fromEntries(
    Object.entries(options.headers || {}).map(([k, v]) => [k.toLowerCase(), v]),
  )
  return {
    method: options.method || 'GET',
    path: options.url || '/api/resumes',
    node: {
      req: {
        method: options.method || 'GET',
        url: options.url || '/api/resumes',
        headers: {
          'host': 'cv.example.com',
          'x-forwarded-proto': 'https',
          ...headers,
        },
      },
    },
    context: {
      cloudflare: {
        env: options.env || {},
      },
    },
  } as unknown as H3Event
}

describe('server/utils/cloudflare', () => {
  let privateKey: CryptoKey
  let jwksResolver: ReturnType<typeof createLocalJWKSet>

  const baseEnv = {
    TEAM_DOMAIN: 'https://example-team.cloudflareaccess.com',
    POLICY_AUD: 'test-aud-123',
  }

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256')
    privateKey = pair.privateKey
    const publicJwk = await exportJWK(pair.publicKey)
    publicJwk.kid = 'test-key-1'
    publicJwk.alg = 'RS256'
    publicJwk.use = 'sig'
    jwksResolver = createLocalJWKSet({ keys: [publicJwk] })
  })

  const signToken = async (claims: {
    email?: string | null
    sub?: string
    aud?: string
    iss?: string
    exp?: string | number
  } = {}) => {
    const payload = claims.email === null
      ? {}
      : { email: claims.email ?? 'alice@example.com' }
    const jwt = new SignJWT(payload)
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
      .setIssuer(claims.iss ?? baseEnv.TEAM_DOMAIN)
      .setAudience(claims.aud ?? baseEnv.POLICY_AUD)
      .setSubject(claims.sub ?? 'user-sub-1')
      .setIssuedAt()

    if (typeof claims.exp === 'number') {
      jwt.setExpirationTime(claims.exp)
    }
    else {
      jwt.setExpirationTime(claims.exp ?? '1h')
    }
    return jwt.sign(privateKey)
  }

  it('validates resume, image IDs, and timestamps safely', () => {
    expect(isSafeResumeId('1732761234567')).toBe(true)
    expect(isSafeResumeId('my-resume_v2')).toBe(true)
    expect(isSafeResumeId('../etc/passwd')).toBe(false)
    expect(isSafeResumeId('')).toBe(false)

    const generated = generateSecureImageId()
    expect(isSafeImageId(generated)).toBe(true)
    expect(isSafeImageId('bad/id')).toBe(false)

    expect(normalizeTimestamp('1732761234567', '0')).toBe('1732761234567')
    expect(normalizeTimestamp('not-a-timestamp', '999')).toBe('999')
    expect(normalizeTimestamp('9'.repeat(50), '999')).toBe('999')
  })

  it('detects image MIME types strictly from magic bytes', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0])
    const jpeg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0, 0, 0, 0, 0, 0])
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0])
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')

    expect(detectImageMime(png)).toBe('image/png')
    expect(detectImageMime(jpeg)).toBe('image/jpeg')
    expect(detectImageMime(gif)).toBe('image/gif')
    expect(detectImageMime(webp)).toBe('image/webp')
    expect(detectImageMime(svg)).toBeNull()
  })

  it('converts D1 BLOB formats into Uint8Array', () => {
    expect(Array.from(toUint8Array([1, 2, 3]))).toEqual([1, 2, 3])
    expect(Array.from(toUint8Array(new Uint8Array([4, 5]).buffer))).toEqual([4, 5])
    expect(Array.from(toUint8Array(new Uint8Array([6, 7])))).toEqual([6, 7])
  })

  it('enforces fail-closed same-origin + scheme checks on mutating methods', () => {
    // Safe GET allowed
    expect(() =>
      assertSameOrigin(mockEvent({
        method: 'GET',
        headers: { origin: 'https://evil.example' },
      })),
    ).not.toThrow()

    // Same-origin HTTPS PUT allowed
    expect(() =>
      assertSameOrigin(mockEvent({
        method: 'PUT',
        headers: {
          'origin': 'https://cv.example.com',
          'sec-fetch-site': 'same-origin',
        },
      })),
    ).not.toThrow()

    // Fails closed when both Origin and Sec-Fetch-Site are missing
    expect(() =>
      assertSameOrigin(mockEvent({ method: 'DELETE' })),
    ).toThrow()

    // Rejects cross-site Sec-Fetch-Site
    expect(() =>
      assertSameOrigin(mockEvent({
        method: 'PUT',
        headers: {
          'origin': 'https://evil.example',
          'sec-fetch-site': 'cross-site',
        },
      })),
    ).toThrow()

    // Rejects Sec-Fetch-Site: none on mutating requests
    expect(() =>
      assertSameOrigin(mockEvent({
        method: 'POST',
        headers: { 'sec-fetch-site': 'none' },
      })),
    ).toThrow()

    // Rejects scheme downgrade (http vs https)
    expect(() =>
      assertSameOrigin(mockEvent({
        method: 'PUT',
        headers: {
          'origin': 'http://cv.example.com',
          'sec-fetch-site': 'same-origin',
        },
      })),
    ).toThrow()
  })

  it('verifies valid Cloudflare Access RS256 JWTs and rejects unauthorized ones', async () => {
    // Missing config -> 500
    await expect(
      verifyAccessRequest(mockEvent({ env: {} }), { jwksResolver }),
    ).rejects.toMatchObject({ statusCode: 500 })

    // Missing token -> 401
    await expect(
      verifyAccessRequest(mockEvent({ env: baseEnv }), { jwksResolver }),
    ).rejects.toMatchObject({ statusCode: 401 })

    // Valid token via Cf-Access-Jwt-Assertion header -> passes & normalizes email
    const validJwt = await signToken({ email: 'Alice@Example.com', sub: 'user-sub-alice' })
    const user = await verifyAccessRequest(
      mockEvent({
        env: baseEnv,
        headers: { 'cf-access-jwt-assertion': validJwt },
      }),
      { jwksResolver },
    )
    expect(user).toEqual({ email: 'alice@example.com', sub: 'user-sub-alice' })

    // Another Access-authorized user -> passes with their own isolated identity
    const secondUserJwt = await signToken({ email: 'bob@example.com', sub: 'user-sub-bob' })
    const secondUser = await verifyAccessRequest(
      mockEvent({
        env: baseEnv,
        headers: { 'cf-access-jwt-assertion': secondUserJwt },
      }),
      { jwksResolver },
    )
    expect(secondUser).toEqual({ email: 'bob@example.com', sub: 'user-sub-bob' })

    // Valid token via CF_Authorization cookie fallback -> passes
    const cookieUser = await verifyAccessRequest(
      mockEvent({
        env: baseEnv,
        headers: { cookie: `CF_Authorization=${validJwt}` },
      }),
      { jwksResolver },
    )
    expect(cookieUser.email).toBe('alice@example.com')

    // Token missing email claim -> 403
    const missingEmailJwt = await signToken({ email: null })
    await expect(
      verifyAccessRequest(
        mockEvent({
          env: baseEnv,
          headers: { 'cf-access-jwt-assertion': missingEmailJwt },
        }),
        { jwksResolver },
      ),
    ).rejects.toMatchObject({ statusCode: 403 })

    // Wrong audience -> 403
    const wrongAudJwt = await signToken({ aud: 'other-app-aud' })
    await expect(
      verifyAccessRequest(
        mockEvent({
          env: baseEnv,
          headers: { 'cf-access-jwt-assertion': wrongAudJwt },
        }),
        { jwksResolver },
      ),
    ).rejects.toMatchObject({ statusCode: 403 })

    // Expired JWT -> 403
    const expiredJwt = await signToken({ exp: Math.floor(Date.now() / 1000) - 60 })
    await expect(
      verifyAccessRequest(
        mockEvent({
          env: baseEnv,
          headers: { 'cf-access-jwt-assertion': expiredJwt },
        }),
        { jwksResolver },
      ),
    ).rejects.toMatchObject({ statusCode: 403 })
  })

  it('requires authenticated user context in getUserId', () => {
    const unauthEvent = mockEvent()
    expect(() => getUserId(unauthEvent)).toThrow()

    const authedEvent = mockEvent()
    authedEvent.context.authUser = { email: 'alice@example.com', sub: 'user-sub-alice' }
    expect(getUserId(authedEvent)).toBe('alice@example.com')
  })
})
