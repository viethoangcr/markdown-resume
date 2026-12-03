import type { ImageListItem, ResumeStorage, ResumeStorageItem } from '~/types'

export interface CloudImageMeta {
  id: string
  name: string
  mimeType: string
  size: number
  createdAt: string
}

export const CLOUD_IMAGE_URL_PREFIX = '/api/images/'

export class SessionExpiredError extends Error {
  constructor(message = 'Cloudflare Access session expired') {
    super(message)
    this.name = 'SessionExpiredError'
  }
}

let reloadingForAuth = false

export const resetSessionExpiredReloadState = (): void => {
  reloadingForAuth = false
}

export const isSessionExpiredResponse = (response: Pick<Response, 'type' | 'status'>): boolean =>
  response.type === 'opaqueredirect'
  || response.status === 401
  || (response.status >= 300 && response.status < 400)

const triggerSessionReload = (): void => {
  if (reloadingForAuth) return
  reloadingForAuth = true
  if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
    window.location.reload()
  }
}

const cloudFetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
  const response = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    redirect: 'manual',
  })

  if (isSessionExpiredResponse(response)) {
    triggerSessionReload()
    throw new SessionExpiredError()
  }

  return response
}

const cloudFetchJson = async <T>(url: string, init: RequestInit = {}): Promise<T> => {
  const response = await cloudFetch(url, init)
  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`)
  }
  return await response.json() as T
}

export const fetchCloudResumes = async (): Promise<ResumeStorage> => {
  const res = await cloudFetchJson<{ resumes: ResumeStorage }>('/api/resumes')
  return res.resumes
}

export const fetchCloudResume = async (id: string): Promise<ResumeStorageItem | null> => {
  try {
    const res = await cloudFetchJson<{ id: string, resume: ResumeStorageItem }>(
      `/api/resumes/${encodeURIComponent(id)}`,
    )
    return res.resume
  }
  catch (err) {
    if (err instanceof SessionExpiredError) throw err
    return null
  }
}

export const putCloudResume = async (id: string, resume: ResumeStorageItem): Promise<void> => {
  await cloudFetchJson(`/api/resumes/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(resume),
  })
}

export const deleteCloudResume = async (id: string): Promise<string | null> => {
  try {
    const res = await cloudFetchJson<{ ok: boolean, name: string }>(
      `/api/resumes/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    )
    return res.name
  }
  catch (err) {
    if (err instanceof SessionExpiredError) throw err
    return null
  }
}

export const importCloudResumes = async (resumes: ResumeStorage): Promise<number> => {
  const res = await cloudFetchJson<{ ok: boolean, count: number }>('/api/resumes/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resumes }),
  })
  return res.count
}

export const fetchCloudImages = async (sortAsc = false): Promise<ImageListItem[]> => {
  const url = sortAsc ? '/api/images?sort=asc' : '/api/images'
  const res = await cloudFetchJson<{ images: CloudImageMeta[] }>(url)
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

  const res = await cloudFetchJson<CloudImageMeta>('/api/images', {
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
    const res = await cloudFetchJson<{ ok: boolean, name: string }>(
      `/api/images/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    )
    return res.name
  }
  catch (err) {
    if (err instanceof SessionExpiredError) throw err
    return null
  }
}

export const fetchCloudImageAsDataUrl = async (id: string): Promise<string | null> => {
  try {
    const response = await cloudFetch(`${CLOUD_IMAGE_URL_PREFIX}${encodeURIComponent(id)}`)
    if (!response.ok) return null
    const blob = await response.blob()
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(reader.result as string)
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
  }
  catch (err) {
    if (err instanceof SessionExpiredError) throw err
    return null
  }
}
