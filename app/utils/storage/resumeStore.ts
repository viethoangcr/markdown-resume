import * as localForage from 'localforage'
import { isClient } from '~/libs/utils'
import type { ResumeStorage, ResumeStorageItem } from '~/types'
import {
  deleteCloudResume,
  fetchCloudResumes,
  importCloudResumes,
  putCloudResume,
} from '../cloudStorage'

const MARKDOWN_RESUME_KEY = 'MARKDOWN_RESUME_data'

/** Persistence primitives behind the resume storage API. */
export interface ResumeStore {
  read(): Promise<ResumeStorage | null>
  write(id: string, resume: ResumeStorageItem): Promise<void>
  remove(id: string): Promise<string | null>
  importAll(resumes: ResumeStorage): Promise<void>
}

/** Upstream IndexedDB persistence (browser-only). */
export const localResumeStore: ResumeStore = {
  async read() {
    return isClient ? localForage.getItem<ResumeStorage>(MARKDOWN_RESUME_KEY) : null
  },

  async write(id, resume) {
    const storage = (await localResumeStore.read()) || {}
    storage[id] = resume
    await localForage.setItem(MARKDOWN_RESUME_KEY, storage)
  },

  async remove(id) {
    const storage = await localResumeStore.read()
    const name = storage?.[id]?.name
    if (!storage || !name) return null

    const { [id]: _removed, ...remaining } = storage
    await localForage.setItem(MARKDOWN_RESUME_KEY, remaining)
    return name
  },

  async importAll(resumes) {
    const storage = (await localResumeStore.read()) || {}
    await localForage.setItem(MARKDOWN_RESUME_KEY, { ...storage, ...resumes })
  },
}

/** Cloudflare D1 persistence via authenticated `/api/resumes` endpoints. */
export const cloudResumeStore: ResumeStore = {
  read: () => fetchCloudResumes(),
  write: (id, resume) => putCloudResume(id, resume),
  remove: id => deleteCloudResume(id),
  importAll: async (resumes) => {
    await importCloudResumes(resumes)
  },
}
