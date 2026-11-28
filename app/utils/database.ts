import * as localForage from 'localforage'
import { downloadFile, uploadFile, copy, isClient, storageToList } from '~/libs/utils'
import { DEFAULT_STYLES, DEFAULT_NAME, DEFAULT_MD_CONTENT, DEFAULT_CSS_CONTENT } from '.'
import {
  getDefaultFullName,
  getDefaultPaperSize,
} from './defaultSettings'
import {
  deleteCloudResume,
  fetchCloudResume,
  fetchCloudResumes,
  importCloudResumes,
  putCloudResume,
} from './cloudStorage'
import { isValidResume } from '~/utils/resumeValidation'
import type { ResumeStorage, ResumeStorageItem, ResumeStyles, PaperType } from '~/types'

const MARKDOWN_RESUME_KEY = 'MARKDOWN_RESUME_data'

// Intentionally clears only local browser cache, never the cloud D1 database.
export const clearResumeStorage = () => localForage.removeItem(MARKDOWN_RESUME_KEY)

export const getStorage = async () =>
  isClient ? fetchCloudResumes() : null

export const getResumeList = async () => {
  const storage = (await getStorage()) || {}
  return storageToList(storage)
    .sort((a, b) => (b.update || b.id).localeCompare(a.update || a.id))
}

export const setResumeStyles = (styles: ResumeStyles) => {
  const { setStyle } = useStyleStore()

  for (const key of Object.keys(styles) as Array<keyof ResumeStyles>)
    setStyle(key, styles[key])
}

export const setResumeMd = (content: string) => {
  const { setData, toggleMdFlag } = useDataStore()

  setData('mdContent', content)
  toggleMdFlag(true)
}

export const setResumeCss = (content: string) => {
  const { setData, toggleCssFlag } = useDataStore()

  setData('cssContent', content)
  toggleCssFlag(true)
}

/**
 * Overwrite data for a given resume to local storage
 *
 * @param id resume id
 * @param resume resume data
 */
export const setResume = (id: string, resume: ResumeStorageItem) => {
  const { setData } = useDataStore()

  setData('curResumeId', id)
  setData('curResumeName', resume.name)
  setResumeMd(resume.markdown)
  setResumeCss(resume.css)
  setResumeStyles(resume.styles)
}

/**
 * Save changes to a certain resume
 *
 * @param id resume id
 * @param resume resume data
 */
export const saveResume = async (
  id: string,
  resume: ResumeStorageItem,
  showToast = true,
) => {
  await putCloudResume(id, resume)

  if (showToast) {
    const toast = useAppToast()
    toast.save()
  }
}

export const saveCurrentResume = (showToast = true) => {
  const { data } = useDataStore()
  const { styles } = useStyleStore()

  if (!data.curResumeId) return

  return saveResume(
    data.curResumeId,
    {
      name: data.curResumeName,
      markdown: data.mdContent,
      css: data.cssContent,
      styles: toRaw(styles),
      update: new Date().getTime().toString(),
    },
    showToast,
  )
}

/**
 * New a resume using default styles and content
 */
export const newResume = async () => {
  const id = new Date().getTime().toString() // generate a new id
  const defaultFullName = getDefaultFullName()
  // Determine resume name and markdown name
  const resumeName = defaultFullName.trim()
    ? `${defaultFullName.trim()} Resume`
    : DEFAULT_NAME
  const markdownNameToUse = defaultFullName.trim() || 'Firstname Lastname'
  // Replace the default name in markdown
  const markdown = DEFAULT_MD_CONTENT.replace('# Firstname Lastname', `# ${markdownNameToUse}`)
  const styles = { ...DEFAULT_STYLES, paper: getDefaultPaperSize() as PaperType }

  const resume = {
    name: resumeName,
    markdown,
    css: DEFAULT_CSS_CONTENT,
    styles,
    update: id,
  } as ResumeStorageItem

  await saveResume(id, resume)

  const toast = useAppToast()
  toast.new()

  return id
}

/**
 * Download data for all resumes to a .json file
 */
export const saveResumesToLocal = async () => {
  const storage = (await getStorage()) || {}
  downloadFile('MARKDOWN_RESUME_data.json', JSON.stringify(storage))
}

/**
 * Import resumes from a local .json file
 *
 * @param callback A callback function to be excuted after importing finished
 */
export const importResumesFromLocal = async (callback?: () => void) => {
  const toast = useAppToast()

  const merge = async (content: string) => {
    try {
      const data = JSON.parse(content) as unknown

      if (
        !data
        || typeof data !== 'object'
        || Array.isArray(data)
        || !Object.values(data).every(isValidResume)
      ) {
        toast.import(false)
        return
      }

      await importCloudResumes(data as ResumeStorage)
      toast.import(true)

      if (callback) callback()
    }
    catch {
      toast.import(false)
    }
  }

  uploadFile(merge, '.json')
}

export const deleteResume = async (id: string) => {
  const toast = useAppToast()
  const deletedName = await deleteCloudResume(id)

  if (deletedName) {
    toast.delete(deletedName)
  }
}

export const switchResume = async (id: string) => {
  if (!isClient) return false

  const toast = useAppToast()
  const resume = await fetchCloudResume(id)

  if (resume) {
    setResume(id, resume)
    toast.switch(resume.name)
    return true
  }

  return false
}

export const duplicateResume = async (id: string) => {
  const toast = useAppToast()
  const storage = await getStorage()

  if (storage && storage[id]) {
    // Generate an id and name for duplicated resume
    const resume = copy(storage[id])
    const newId = new Date().getTime().toString()
    const originalName = resume.name

    // Strip any existing "copy X" suffix to get the base name
    const baseName = originalName.replace(/ copy \d+$/i, '')

    // Check for existing copies of the base name
    // (escape the base name so regex metacharacters in resume names don't break the pattern)
    const escapedBaseName = baseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const copyRegex = new RegExp(`^${escapedBaseName} copy (\\d+)$`, 'i')
    let maxCopyNumber = 0

    Object.values(storage).forEach((item) => {
      const match = item.name.match(copyRegex)
      if (match) {
        const num = parseInt(match[1]!, 10)
        if (num > maxCopyNumber) {
          maxCopyNumber = num
        }
      }
    })

    const newCopyNumber = maxCopyNumber + 1
    const newName = `${baseName} copy ${newCopyNumber}`
    resume.name = newName
    resume.update = newId

    await putCloudResume(newId, resume)
    toast.duplicate(originalName, newName)
  }
}

export const renameResume = async (id: string, name: string) => {
  const existing = await fetchCloudResume(id)
  if (!existing) return

  await putCloudResume(id, {
    ...existing,
    name,
    update: new Date().getTime().toString(),
  })

  const toast = useAppToast()
  toast.save()
}
