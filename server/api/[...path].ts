import { createError, defineEventHandler } from 'h3'

// Keep unknown API paths as JSON 404s instead of falling through to the SPA renderer.
export default defineEventHandler(() => {
  throw createError({
    statusCode: 404,
    statusMessage: 'API route not found',
  })
})
