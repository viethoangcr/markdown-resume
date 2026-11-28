import * as localForage from 'localforage'
import { isClient } from '~/libs/utils'
import {
  CLOUD_IMAGE_URL_PREFIX,
  deleteCloudImage,
  fetchCloudImageAsDataUrl,
  fetchCloudImages,
  uploadCloudImage,
} from './cloudStorage'
import type { ImageStorage, ImageListItem } from '~/types'

const IMAGE_GALLERY_KEY = 'MARKDOWN_RESUME_images'

// Intentionally clears only local browser cache, never cloud D1 images.
export const clearImageStorage = () => localForage.removeItem(IMAGE_GALLERY_KEY)

/** Authenticated Worker URL backed by Cloudflare D1 */
export const getImageUrl = (id: string) => `${CLOUD_IMAGE_URL_PREFIX}${id}`

export const getImageStorage = async () =>
  isClient ? localForage.getItem<ImageStorage>(IMAGE_GALLERY_KEY) : null

export const getImageList = async (sortAsc = false) =>
  isClient ? fetchCloudImages(sortAsc) : []

/**
 * Upload an image to the Cloudflare D1 backend.
 */
export const saveImage = async (
  name: string,
  blob: Blob,
  mimeType: string,
  _size: number,
): Promise<ImageListItem> => uploadCloudImage(name, blob, mimeType)

/**
 * Replace all /api/images/<id> and legacy ./images/<id> src references
 * with inline base64 data URLs fetched from the authenticated backend.
 */
export const inlineImagesInHtml = async (html: string): Promise<string> => {
  const pattern = /(?<=["'(])(?:https?:\/\/[^/"']*)?(?:\.\/images\/|\/api\/images\/)([\w-]+)/g

  const matches = [...new Set([...html.matchAll(pattern)].map(m => m[1]!))]
  if (matches.length === 0) return html

  const replacements: Record<string, string> = {}
  await Promise.all(
    matches.map(async (id) => {
      const dataUrl = await fetchCloudImageAsDataUrl(id)
      if (dataUrl) replacements[id] = dataUrl
    }),
  )

  return html.replace(pattern, (match, id) => replacements[id] ?? match)
}

/**
 * Delete an image from Cloudflare D1 by id.
 */
export const deleteImage = async (id: string): Promise<string | null> =>
  deleteCloudImage(id)
