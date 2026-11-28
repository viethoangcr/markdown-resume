import { createError, defineEventHandler, getRouterParam, setHeader } from 'h3'
import {
  ALLOWED_IMAGE_MIMES,
  getDb,
  isSafeImageId,
  toUint8Array,
} from '../../utils/cloudflare'

interface ImageDataRow {
  mime_type: string
  data: unknown
}

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') || ''
  if (!isSafeImageId(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid image ID' })
  }

  const db = getDb(event)
  const row = await db
    .prepare('SELECT mime_type, data FROM images WHERE id = ?')
    .bind(id)
    .first<ImageDataRow>()

  if (!row) {
    throw createError({ statusCode: 404, statusMessage: 'Image not found' })
  }

  const mimeType = ALLOWED_IMAGE_MIMES.has(row.mime_type)
    ? row.mime_type
    : 'application/octet-stream'

  const bytes = toUint8Array(row.data)
  setHeader(event, 'Content-Type', mimeType)
  setHeader(event, 'Cache-Control', 'private, max-age=3600')
  setHeader(event, 'X-Content-Type-Options', 'nosniff')
  setHeader(event, 'Content-Security-Policy', 'default-src \'none\'; sandbox')

  return bytes
})
