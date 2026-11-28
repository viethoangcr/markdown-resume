import { createError, defineEventHandler, getRouterParam } from 'h3'
import { getDb, getUserId, isSafeImageId } from '../../utils/cloudflare'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') || ''
  if (!isSafeImageId(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid image ID' })
  }

  const userId = getUserId(event)
  const db = getDb(event)
  const existing = await db
    .prepare('SELECT name FROM images WHERE user_id = ? AND id = ?')
    .bind(userId, id)
    .first<{ name: string }>()

  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Image not found' })
  }

  await db.prepare('DELETE FROM images WHERE user_id = ? AND id = ?').bind(userId, id).run()

  return { ok: true, id, name: existing.name }
})
