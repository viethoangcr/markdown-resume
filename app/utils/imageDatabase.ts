import * as localForage from 'localforage'
import { isClient } from '~/libs/utils'
import { imageStore } from './storage'
import type { ImageListItem } from '~/types'

const IMAGE_GALLERY_KEY = 'MARKDOWN_RESUME_images'

// Intentionally clears only local browser cache, never cloud D1 images.
export const clearImageStorage = () => localForage.removeItem(IMAGE_GALLERY_KEY)

/** URL of an image in the active storage backend */
export const getImageUrl = (id: string) => imageStore().urlFor(id)

export const getImageList = async (sortAsc = false) =>
  isClient ? imageStore().list(sortAsc) : []

/**
 * Save an image Blob via the active storage backend.
 */
export const saveImage = async (
  name: string,
  blob: Blob,
  mimeType: string,
  size: number,
): Promise<ImageListItem> => imageStore().save(name, blob, mimeType, size)

const IMAGE_REFERENCE_PATTERN = /(?<=["'(])(?:https?:\/\/[^/"']*)?(?:\.\/images\/|\/api\/images\/)([\w-]+)/g

/**
 * Replace all `/api/images/<id>` and legacy `./images/<id>` src references
 * in an HTML string with inline base64 data URLs so exports are self-contained.
 */
export const inlineImagesInHtml = async (html: string): Promise<string> => {
  const matches = [...new Set([...html.matchAll(IMAGE_REFERENCE_PATTERN)].map(m => m[1]!))]
  if (matches.length === 0) return html

  const store = imageStore()
  const replacements: Record<string, string> = {}
  await Promise.all(
    matches.map(async (id) => {
      const dataUrl = await store.toDataUrl(id)
      if (dataUrl) replacements[id] = dataUrl
    }),
  )

  return html.replace(IMAGE_REFERENCE_PATTERN, (match, id) => replacements[id] ?? match)
}

/**
 * Delete an image by id via the active storage backend.
 */
export const deleteImage = async (id: string): Promise<string | null> =>
  imageStore().remove(id)
