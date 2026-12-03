import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fetchCloudImages,
  fetchCloudResume,
  fetchCloudResumes,
  putCloudResume,
  resetSessionExpiredReloadState,
  SessionExpiredError,
  uploadCloudImage,
} from './cloudStorage'
import type { ResumeStorageItem } from '~/types'

const sampleResume: ResumeStorageItem = {
  name: 'Test Resume',
  markdown: '# Test',
  css: '',
  styles: {
    marginV: 40,
    marginH: 40,
    lineHeight: 1.3,
    paragraphSpace: 5,
    themeColor: '#000000',
    fontCJK: { name: '华康宋体', fontFamily: 'HKST' },
    fontEN: { name: 'Minion Pro', fontFamily: 'MinionPro' },
    fontSize: 15,
    paper: 'A4',
  },
  update: '1700000000000',
}

describe('cloudStorage', () => {
  const reloadMock = vi.fn()
  const fetchMock = vi.fn()

  beforeEach(() => {
    resetSessionExpiredReloadState()
    reloadMock.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('window', {
      location: { reload: reloadMock },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    resetSessionExpiredReloadState()
  })

  it('reloads and throws SessionExpiredError on opaqueredirect response', async () => {
    fetchMock.mockResolvedValue({
      type: 'opaqueredirect',
      status: 0,
      ok: false,
    })

    await expect(fetchCloudResumes()).rejects.toBeInstanceOf(SessionExpiredError)
    expect(reloadMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/api/resumes', {
      credentials: 'same-origin',
      redirect: 'manual',
    })
  })

  it('reloads and throws SessionExpiredError on 401 response', async () => {
    fetchMock.mockResolvedValue({
      type: 'basic',
      status: 401,
      ok: false,
    })

    await expect(fetchCloudResumes()).rejects.toBeInstanceOf(SessionExpiredError)
    expect(reloadMock).toHaveBeenCalledTimes(1)
  })

  it('triggers reload only once for concurrent expired requests', async () => {
    fetchMock.mockResolvedValue({
      type: 'opaqueredirect',
      status: 0,
      ok: false,
    })

    const results = await Promise.allSettled([fetchCloudResumes(), fetchCloudImages()])

    expect(results[0].status).toBe('rejected')
    expect(results[1].status).toBe('rejected')
    expect(reloadMock).toHaveBeenCalledTimes(1)
  })

  it('returns null on 404 in fetchCloudResume without reloading, but reloads on 401/opaqueredirect', async () => {
    fetchMock.mockResolvedValueOnce({
      type: 'basic',
      status: 404,
      ok: false,
    })

    await expect(fetchCloudResume('missing')).resolves.toBeNull()
    expect(reloadMock).not.toHaveBeenCalled()

    fetchMock.mockResolvedValueOnce({
      type: 'opaqueredirect',
      status: 0,
      ok: false,
    })

    await expect(fetchCloudResume('expired')).rejects.toBeInstanceOf(SessionExpiredError)
    expect(reloadMock).toHaveBeenCalledTimes(1)
  })

  it('sends PUT with JSON headers, serialized body, credentials, and manual redirect', async () => {
    fetchMock.mockResolvedValue({
      type: 'basic',
      status: 200,
      ok: true,
      json: async () => ({ ok: true }),
    })

    await putCloudResume('123', sampleResume)

    expect(fetchMock).toHaveBeenCalledWith('/api/resumes/123', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sampleResume),
      credentials: 'same-origin',
      redirect: 'manual',
    })
  })

  it('requests /api/images?sort=asc with manual redirect when sortAsc is true', async () => {
    fetchMock.mockResolvedValue({
      type: 'basic',
      status: 200,
      ok: true,
      json: async () => ({ images: [] }),
    })

    await fetchCloudImages(true)

    expect(fetchMock).toHaveBeenCalledWith('/api/images?sort=asc', {
      credentials: 'same-origin',
      redirect: 'manual',
    })
  })

  it('uploads FormData without manually setting Content-Type', async () => {
    fetchMock.mockResolvedValue({
      type: 'basic',
      status: 200,
      ok: true,
      json: async () => ({
        id: '1_abc',
        name: 'photo.png',
        mimeType: 'image/png',
        size: 4,
        createdAt: '2026-01-01T00:00:00Z',
      }),
    })

    const blob = new Blob(['test'], { type: 'image/png' })
    const result = await uploadCloudImage('photo.png', blob, 'image/png')

    expect(result.id).toBe('1_abc')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/api/images')
    expect(init.method).toBe('POST')
    expect(init.body).toBeInstanceOf(FormData)
    expect(init.headers).toBeUndefined()
    expect(init.credentials).toBe('same-origin')
    expect(init.redirect).toBe('manual')
  })
})
