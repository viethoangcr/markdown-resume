import { useRuntimeConfig } from '#imports'
import { cloudImageStore, localImageStore, type ImageStore } from './imageStore'
import { cloudResumeStore, localResumeStore, type ResumeStore } from './resumeStore'

export const isLocalStorageMode = (): boolean =>
  useRuntimeConfig().public.storageDriver === 'local'

/** Resolves the active resume persistence backend. */
export const resumeStore = (): ResumeStore =>
  isLocalStorageMode() ? localResumeStore : cloudResumeStore

/** Resolves the active image persistence backend. */
export const imageStore = (): ImageStore =>
  isLocalStorageMode() ? localImageStore : cloudImageStore
