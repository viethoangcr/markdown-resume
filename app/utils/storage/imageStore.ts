import * as localForage from 'localforage'
import { isClient, storageToList } from '~/libs/utils'
import type { ImageStorage, ImageListItem, ImageStorageItem } from '~/types'
import {
  CLOUD_IMAGE_URL_PREFIX,
  deleteCloudImage,
  fetchCloudImageAsDataUrl,
  fetchCloudImages,
  uploadCloudImage,
} from '../cloudStorage'

const IMAGE_GALLERY_KEY = 'MARKDOWN_RESUME_images'

/** Image persistence primitives behind the image storage API. */
export interface ImageStore {
  urlFor(id: string): string
  list(sortAsc?: boolean): Promise<ImageListItem[]>
  save(name: string, blob: Blob, mimeType: string, size: number): Promise<ImageListItem>
  remove(id: string): Promise<string | null>
  toDataUrl(id: string): Promise<string | null>
}

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })

const readLocalImages = async () =>
  isClient ? localForage.getItem<ImageStorage>(IMAGE_GALLERY_KEY) : null

/** Upstream IndexedDB persistence, served by the image Service Worker. */
export const localImageStore: ImageStore = {
  urlFor: id => `./images/${id}`,

  async list(sortAsc = false) {
    const storage = (await readLocalImages()) || {}

    return storageToList(storage).sort((a, b) => {
      const cmp = a.createdAt.localeCompare(b.createdAt)
      return sortAsc ? cmp : -cmp
    })
  },

  async save(name, blob, mimeType, size) {
    const storage = (await readLocalImages()) || {}

    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const item: ImageStorageItem = {
      name,
      blob,
      mimeType,
      size,
      createdAt: new Date().toISOString(),
    }

    storage[id] = item
    await localForage.setItem(IMAGE_GALLERY_KEY, storage)

    return { id, ...item }
  },

  async remove(id) {
    const storage = await readLocalImages()
    const name = storage?.[id]?.name
    if (!storage || !name) return null

    const { [id]: _removed, ...remaining } = storage
    await localForage.setItem(IMAGE_GALLERY_KEY, remaining)
    return name
  },

  async toDataUrl(id) {
    const item = (await readLocalImages())?.[id]
    return item ? blobToDataUrl(item.blob) : null
  },
}

/** Cloudflare D1 persistence via authenticated `/api/images` endpoints. */
export const cloudImageStore: ImageStore = {
  urlFor: id => `${CLOUD_IMAGE_URL_PREFIX}${id}`,
  list: sortAsc => fetchCloudImages(sortAsc),
  save: (name, blob, mimeType) => uploadCloudImage(name, blob, mimeType),
  remove: id => deleteCloudImage(id),
  toDataUrl: id => fetchCloudImageAsDataUrl(id),
}
