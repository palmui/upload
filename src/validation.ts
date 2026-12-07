import type { FileValidationOptions, FileValidationResult, FileUploadRejection } from './types.js'

const fileKey = (file: File) => JSON.stringify([file.name, file.size, file.lastModified])
const imageExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.svg', '.bmp', '.ico', '.tiff', '.heic', '.heif']

export const imageAccept = ['image/*', ...imageExtensions].join(',')
export function isImage(file: File) {
  return file.type ? file.type.toLowerCase().startsWith('image/') : imageExtensions.some(extension => file.name.toLowerCase().endsWith(extension))
}

export function fileLimit(options: FileValidationOptions) {
  if (!options.multiple) return 1
  return options.maxFiles !== undefined && Number.isFinite(options.maxFiles)
    ? Math.max(0, Math.floor(options.maxFiles))
    : Number.POSITIVE_INFINITY
}

export function validateFiles(batch: readonly File[], existing: readonly File[], options: FileValidationOptions, allow?: (file: File) => boolean): FileValidationResult {
  const allowed = options.accept?.toLowerCase().split(',').map(rule => rule.trim()).filter(Boolean) ?? []
  const maxSize = options.maxFileSize !== undefined && Number.isFinite(options.maxFileSize)
    ? Math.max(0, options.maxFileSize)
    : Number.POSITIVE_INFINITY
  const limit = fileLimit(options)
  const previous = options.multiple ? existing.length : 0
  const seen = new Set(existing.map(fileKey))
  const accepted: File[] = []
  const rejected: FileUploadRejection[] = []
  for (const file of batch) {
    const name = file.name.toLowerCase()
    const type = file.type.toLowerCase().split(';', 1)[0]!
    const matches = allowed.length === 0 || allowed.some(rule => {
      if (rule.startsWith('.')) return name.endsWith(rule)
      if (rule.endsWith('/*')) return type.startsWith(rule.slice(0, -1))
      return rule === type
    })
    const key = fileKey(file)
    if (!matches || (allow && !allow(file))) rejected.push({ file, reason: 'type' })
    else if (file.size > maxSize) rejected.push({ file, reason: 'size' })
    else if (seen.has(key)) rejected.push({ file, reason: 'duplicate' })
    else if (previous + accepted.length >= limit) rejected.push({ file, reason: 'limit' })
    else {
      accepted.push(file)
      seen.add(key)
    }
  }
  return Object.freeze({ accepted: Object.freeze(accepted), rejected: Object.freeze(rejected.map(item => Object.freeze(item))) })
}
