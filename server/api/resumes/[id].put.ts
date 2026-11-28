import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { isValidResume } from '~/utils/resumeValidation'
import {
  getDb,
  getUserId,
  isSafeResumeId,
  MAX_RESUME_BYTES,
  MAX_VERSIONS_PER_RESUME,
  normalizeTimestamp,
  VERSION_SNAPSHOT_MIN_INTERVAL_MS,
} from '../../utils/cloudflare'

interface ExistingResumeRow {
  name: string
  markdown: string
  css: string
  styles_json: string
  created_at: string
}

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') || ''
  if (!isSafeResumeId(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid resume ID' })
  }

  const body = await readBody(event)
  if (!isValidResume(body)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid resume payload' })
  }

  const stylesJson = JSON.stringify(body.styles)
  const totalBytes = new TextEncoder().encode(
    body.name + body.markdown + body.css + stylesJson,
  ).byteLength

  if (totalBytes > MAX_RESUME_BYTES) {
    throw createError({
      statusCode: 413,
      statusMessage: 'Resume payload exceeds 1 MB limit',
    })
  }

  const nowMs = Date.now()
  const now = normalizeTimestamp(body.update, String(nowMs))
  const userId = getUserId(event)
  const db = getDb(event)

  const existing = await db
    .prepare(
      `SELECT name, markdown, css, styles_json, created_at
       FROM resumes
       WHERE user_id = ? AND id = ? AND deleted_at IS NULL`,
    )
    .bind(userId, id)
    .first<ExistingResumeRow>()

  const statements = []

  // Snapshot previous state before overwriting when content changed,
  // throttled to avoid flushing history on every Enter auto-save.
  const hasChanged = existing
    && (existing.markdown !== body.markdown
      || existing.css !== body.css
      || existing.styles_json !== stylesJson
      || existing.name !== body.name)

  if (hasChanged) {
    const renamed = existing.name !== body.name
    let shouldSnapshot = renamed
    if (!shouldSnapshot) {
      const latestVersion = await db
        .prepare(
          `SELECT created_at FROM resume_versions
           WHERE user_id = ? AND resume_id = ?
           ORDER BY id DESC
           LIMIT 1`,
        )
        .bind(userId, id)
        .first<{ created_at: string }>()
      const lastSnapshotMs = latestVersion ? Number(latestVersion.created_at) : 0
      shouldSnapshot = !Number.isFinite(lastSnapshotMs)
        || nowMs - lastSnapshotMs >= VERSION_SNAPSHOT_MIN_INTERVAL_MS
    }

    if (shouldSnapshot) {
      statements.push(
        db
          .prepare(
            `INSERT INTO resume_versions (user_id, resume_id, name, markdown, css, styles_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(userId, id, existing.name, existing.markdown, existing.css, existing.styles_json, String(nowMs)),
      )
      statements.push(
        db
          .prepare(
            `DELETE FROM resume_versions
             WHERE user_id = ?
               AND resume_id = ?
               AND id NOT IN (
                 SELECT id FROM resume_versions
                 WHERE user_id = ? AND resume_id = ?
                 ORDER BY id DESC
                 LIMIT ?
               )`,
          )
          .bind(userId, id, userId, id, MAX_VERSIONS_PER_RESUME),
      )
    }
  }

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
      .bind(userId, id, body.name, body.markdown, body.css, stylesJson, now, existing?.created_at || now),
  )

  await db.batch(statements)

  return { ok: true, id, update: now }
})
