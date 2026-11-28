import { defineEventHandler } from 'h3'
import type { ResumeStorage, ResumeStorageItem, ResumeStyles } from '~/types'
import { getDb } from '../../utils/cloudflare'

interface ResumeRow {
  id: string
  name: string
  markdown: string
  css: string
  styles_json: string
  updated_at: string
}

export default defineEventHandler(async (event) => {
  const db = getDb(event)
  const { results } = await db
    .prepare(
      `SELECT id, name, markdown, css, styles_json, updated_at
       FROM resumes
       WHERE deleted_at IS NULL
       ORDER BY updated_at DESC`,
    )
    .all<ResumeRow>()

  const resumes: ResumeStorage = {}
  for (const row of results) {
    resumes[row.id] = {
      name: row.name,
      markdown: row.markdown,
      css: row.css,
      styles: JSON.parse(row.styles_json) as ResumeStyles,
      update: row.updated_at,
    } satisfies ResumeStorageItem
  }

  return { resumes }
})
