import { createError, defineEventHandler, getRouterParam } from 'h3'
import type { ResumeStorageItem, ResumeStyles } from '~/types'
import { getDb, getUserId, isSafeResumeId } from '../../utils/cloudflare'

interface ResumeRow {
  id: string
  name: string
  markdown: string
  css: string
  styles_json: string
  updated_at: string
}

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') || ''
  if (!isSafeResumeId(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid resume ID' })
  }

  const userId = getUserId(event)
  const db = getDb(event)
  const row = await db
    .prepare(
      `SELECT id, name, markdown, css, styles_json, updated_at
       FROM resumes
       WHERE user_id = ? AND id = ? AND deleted_at IS NULL`,
    )
    .bind(userId, id)
    .first<ResumeRow>()

  if (!row) {
    throw createError({ statusCode: 404, statusMessage: 'Resume not found' })
  }

  const resume: ResumeStorageItem = {
    name: row.name,
    markdown: row.markdown,
    css: row.css,
    styles: JSON.parse(row.styles_json) as ResumeStyles,
    update: row.updated_at,
  }

  return { id: row.id, resume }
})
