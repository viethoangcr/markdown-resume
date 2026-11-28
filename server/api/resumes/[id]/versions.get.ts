import { createError, defineEventHandler, getRouterParam } from 'h3'
import { getDb, getUserId, isSafeResumeId } from '../../../utils/cloudflare'

interface VersionRow {
  id: number
  resume_id: string
  name: string
  created_at: string
}

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') || ''
  if (!isSafeResumeId(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid resume ID' })
  }

  const userId = getUserId(event)
  const db = getDb(event)
  const { results } = await db
    .prepare(
      `SELECT id, resume_id, name, created_at
       FROM resume_versions
       WHERE user_id = ? AND resume_id = ?
       ORDER BY id DESC`,
    )
    .bind(userId, id)
    .all<VersionRow>()

  return { versions: results }
})
