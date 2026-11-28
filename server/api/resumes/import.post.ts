import { createError, defineEventHandler, readBody } from 'h3'
import type { ResumeStorage } from '~/types'
import { isValidResume } from '~/utils/resumeValidation'
import {
  getDb,
  getUserId,
  isSafeResumeId,
  MAX_RESUME_BYTES,
  normalizeTimestamp,
} from '../../utils/cloudflare'

const MAX_IMPORT_ITEMS = 100

export default defineEventHandler(async (event) => {
  const body = await readBody<{ resumes?: ResumeStorage }>(event)
  const resumes = body?.resumes

  if (!resumes || typeof resumes !== 'object' || Array.isArray(resumes)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid import payload' })
  }

  const entries = Object.entries(resumes)
  if (entries.length === 0) {
    return { ok: true, count: 0 }
  }
  if (entries.length > MAX_IMPORT_ITEMS) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Import limit exceeded',
      message: `Import exceeds maximum of ${MAX_IMPORT_ITEMS} resumes`,
    })
  }

  const userId = getUserId(event)
  const db = getDb(event)
  const statements = []
  const fallbackNow = String(Date.now())

  for (const [id, resume] of entries) {
    if (!isSafeResumeId(id) || !isValidResume(resume)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Invalid resume entry',
        message: 'One or more resume entries failed validation',
      })
    }

    const stylesJson = JSON.stringify(resume.styles)
    const byteLength = new TextEncoder().encode(
      resume.name + resume.markdown + resume.css + stylesJson,
    ).byteLength
    if (byteLength > MAX_RESUME_BYTES) {
      throw createError({
        statusCode: 413,
        statusMessage: 'Resume payload too large',
        message: 'A resume entry exceeds the 1 MB size limit',
      })
    }

    const updatedAt = normalizeTimestamp(resume.update, fallbackNow)
    statements.push(
      db
        .prepare(
          `INSERT INTO resumes (user_id, id, name, markdown, css, styles_json, updated_at, created_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)
           ON CONFLICT(user_id, id) DO UPDATE SET
             name = excluded.name,
             markdown = excluded.markdown,
             css = excluded.css,
             styles_json = excluded.styles_json,
             updated_at = excluded.updated_at,
             deleted_at = NULL`,
        )
        .bind(userId, id, resume.name, resume.markdown, resume.css, stylesJson, updatedAt, updatedAt),
    )
  }

  await db.batch(statements)

  return { ok: true, count: entries.length }
})
