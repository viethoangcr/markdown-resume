import { defineEventHandler, setHeader } from 'h3'
import { assertSameOrigin, verifyAccessRequest } from '../utils/cloudflare'

export default defineEventHandler(async (event) => {
  const pathname = event.path.split('?')[0] || ''
  if (!pathname.startsWith('/api/')) return

  setHeader(event, 'X-Content-Type-Options', 'nosniff')
  // Default every API response (including 4xx/5xx and DELETE) to private, no-store.
  // Successful GET /api/images/:id overrides this with private caching after validation.
  setHeader(event, 'Cache-Control', 'private, no-store')

  assertSameOrigin(event)
  event.context.authUser = await verifyAccessRequest(event)
})
