import { createError, defineEventHandler, getRouterParam } from 'h3'
import { getDb, getUserId, isSafeResumeId } from '../../utils/cloudflare'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') || ''
  if (!isSafeResumeId(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid resume ID' })
  }

  const userId = getUserId(event)
  const db = getDb(event)
  const existing = await db
    .prepare('SELECT name FROM resumes WHERE user_id = ? AND id = ? AND deleted_at IS NULL')
    .bind(userId, id)
    .first<{ name: string }>()

  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Resume not found' })
  }

  const deletedAt = new Date().toISOString()
  await db
    .prepare('UPDATE resumes SET deleted_at = ? WHERE user_id = ? AND id = ?')
    .bind(deletedAt, userId, id)
    .run()

  return { ok: true, id, name: existing.name }
})
