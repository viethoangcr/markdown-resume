import { createError, defineEventHandler, readMultipartFormData } from 'h3'
import {
  detectImageMime,
  generateSecureImageId,
  getDb,
  getUserId,
  MAX_IMAGE_BYTES,
} from '../../utils/cloudflare'

export default defineEventHandler(async (event) => {
  const parts = await readMultipartFormData(event)
  const file = parts?.find(part => part.name === 'file')

  if (!file || !file.data || file.data.byteLength === 0) {
    throw createError({ statusCode: 400, statusMessage: 'Missing image file' })
  }

  if (file.data.byteLength > MAX_IMAGE_BYTES) {
    throw createError({
      statusCode: 413,
      statusMessage: 'Image exceeds 1.5 MB D1 storage limit',
    })
  }

  const bytes = new Uint8Array(file.data)
  const detectedMime = detectImageMime(bytes)
  if (!detectedMime) {
    throw createError({
      statusCode: 415,
      statusMessage: 'Unsupported image format. Allowed: PNG, JPEG, WebP, GIF',
    })
  }

  const id = generateSecureImageId()
  const name = (file.filename || `image_${id}`).slice(0, 255)
  const size = bytes.byteLength
  const createdAt = new Date().toISOString()

  const userId = getUserId(event)
  const db = getDb(event)
  await db
    .prepare(
      `INSERT INTO images (user_id, id, name, mime_type, size, data, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(userId, id, name, detectedMime, size, bytes, createdAt)
    .run()

  return {
    id,
    name,
    mimeType: detectedMime,
    size,
    createdAt,
  }
})
