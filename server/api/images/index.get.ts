import { defineEventHandler, getQuery } from 'h3'
import { getDb } from '../../utils/cloudflare'

interface ImageMetaRow {
  id: string
  name: string
  mime_type: string
  size: number
  created_at: string
}

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const sortAsc = query.sort === 'asc'
  const order = sortAsc ? 'ASC' : 'DESC'

  const db = getDb(event)
  const { results } = await db
    .prepare(
      `SELECT id, name, mime_type, size, created_at
       FROM images
       ORDER BY created_at ${order}`,
    )
    .all<ImageMetaRow>()

  return {
    images: results.map(row => ({
      id: row.id,
      name: row.name,
      mimeType: row.mime_type,
      size: row.size,
      createdAt: row.created_at,
    })),
  }
})
