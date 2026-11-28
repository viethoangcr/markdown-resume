import type { ImageListItem, ResumeStorage, ResumeStorageItem } from '~/types'

export interface CloudUser {
  authenticated: boolean
  email: string
}

export interface CloudImageMeta {
  id: string
  name: string
  mimeType: string
  size: number
  createdAt: string
}

export const CLOUD_IMAGE_URL_PREFIX = '/api/images/'

export const fetchCloudUser = async (): Promise<CloudUser | null> => {
  try {
    return await $fetch<CloudUser>('/api/me')
  }
  catch {
    return null
  }
}

export const fetchCloudResumes = async (): Promise<ResumeStorage> => {
  const res = await $fetch<{ resumes: ResumeStorage }>('/api/resumes')
  return res.resumes
}

export const fetchCloudResume = async (id: string): Promise<ResumeStorageItem | null> => {
  try {
    const res = await $fetch<{ id: string, resume: ResumeStorageItem }>(`/api/resumes/${encodeURIComponent(id)}`)
    return res.resume
  }
  catch {
    return null
  }
}

export const putCloudResume = async (id: string, resume: ResumeStorageItem): Promise<void> => {
  await $fetch(`/api/resumes/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: resume,
  })
}

export const deleteCloudResume = async (id: string): Promise<string | null> => {
  try {
    const res = await $fetch<{ ok: boolean, name: string }>(`/api/resumes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
    return res.name
  }
  catch {
    return null
  }
}

export const importCloudResumes = async (resumes: ResumeStorage): Promise<number> => {
  const res = await $fetch<{ ok: boolean, count: number }>('/api/resumes/import', {
    method: 'POST',
    body: { resumes },
  })
  return res.count
}

export const fetchCloudImages = async (sortAsc = false): Promise<ImageListItem[]> => {
  const res = await $fetch<{ images: CloudImageMeta[] }>('/api/images', {
    query: sortAsc ? { sort: 'asc' } : undefined,
  })
  return res.images.map(img => ({
    ...img,
    // Cloud images are streamed on demand via /api/images/:id instead of stored as IndexedDB Blobs
    blob: new Blob([], { type: img.mimeType }),
  }))
}

export const uploadCloudImage = async (
  name: string,
  blob: Blob,
  mimeType: string,
): Promise<ImageListItem> => {
  const form = new FormData()
  form.append('file', blob, name)

  const res = await $fetch<CloudImageMeta>('/api/images', {
    method: 'POST',
    body: form,
  })

  return {
    ...res,
    blob: new Blob([], { type: res.mimeType || mimeType }),
  }
}

export const deleteCloudImage = async (id: string): Promise<string | null> => {
  try {
    const res = await $fetch<{ ok: boolean, name: string }>(`/api/images/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
    return res.name
  }
  catch {
    return null
  }
}

export const fetchCloudImageAsDataUrl = async (id: string): Promise<string | null> => {
  try {
    const response = await fetch(`${CLOUD_IMAGE_URL_PREFIX}${encodeURIComponent(id)}`, {
      credentials: 'same-origin',
    })
    if (!response.ok) return null
    const blob = await response.blob()
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(reader.result as string)
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
  }
  catch {
    return null
  }
}
