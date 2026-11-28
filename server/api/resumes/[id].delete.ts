import { createError, defineEventHandler, getRouterParam } from 'h3'
import { getDb, isSafeResumeId } from '../../utils/cloudflare'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') || ''
  if (!isSafeResumeId(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid resume ID' })
  }

  const db = getDb(event)
  const existing = await db
    .prepare('SELECT name FROM resumes WHERE id = ? AND deleted_at IS NULL')
    .bind(id)
    .first<{ name: string }>()

  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Resume not found' })
  }

  const deletedAt = new Date().toISOString()
  await db
    .prepare('UPDATE resumes SET deleted_at = ? WHERE id = ?')
    .bind(deletedAt, id)
    .run()

  return { ok: true, id, name: existing.name }
})
