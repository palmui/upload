export type FileUploadStatus = 'queued' | 'uploading' | 'uploaded' | 'error' | 'cancelled'
export type FileUploadRejectReason = 'type' | 'size' | 'limit' | 'duplicate'

export interface FileUploadRejection {
  readonly file: File
  readonly reason: FileUploadRejectReason
}

export interface FileUploadItem {
  readonly id: string
  readonly file: File
  readonly status: FileUploadStatus
  readonly progress: number | null
}

export interface FileUploadContext {
  readonly signal: AbortSignal
  /** A percentage from 0 to 100. Omit progress when the total size is unknown. */
  readonly onProgress: (percent: number) => void
}

export type FileUploadTransport = (file: File, context: FileUploadContext) => Promise<unknown>

export interface FileUploadLabels {
  label: string
  pick: string
  drop: string
  upload: string
  remove: string
  cancel: string
  retry: string
  readonly progress: string
  queued: string
  selected: string
  uploading: string
  uploaded: string
  error: string
  cancelled: string
  type: string
  size: string
  limit: string
  duplicate: string
  attachments?: string
  imagesLabel?: string
  addImages?: string
  maxSize?: string
  fileCount?: string
}


export interface FileValidationOptions {
  accept?: string | undefined
  multiple?: boolean | undefined
  maxFiles?: number | undefined
  maxFileSize?: number | undefined
}
export interface FileValidationResult {
  readonly accepted: readonly File[]
  readonly rejected: readonly FileUploadRejection[]
}
export interface FileUploadQueueOptions extends FileValidationOptions {
  files?: readonly File[] | undefined
  /** In controlled mode additions/removals only propose a new file list. Call setFiles to commit it. */
  controlled?: boolean | undefined
  upload?: FileUploadTransport | undefined
  autoUpload?: boolean | undefined
  concurrency?: number | undefined
  disabled?: boolean | undefined
  allow?: ((file: File) => boolean) | undefined
}
export interface FileUploadQueueEvents {
  onChange?: ((files: readonly File[]) => void) | undefined
  onReject?: ((rejections: readonly FileUploadRejection[]) => void) | undefined
  onSuccess?: ((file: File, response: unknown) => void) | undefined
  onError?: ((file: File, error: unknown) => void) | undefined
  /** Observer failures never change a transport result or stop the queue. */
  onObserverError?: ((error: unknown) => void) | undefined
}
export interface FileUploadQueueState {
  readonly items: readonly FileUploadItem[]
  readonly rejections: readonly FileUploadRejection[]
  readonly canUpload: boolean
  readonly activeCount: number
  readonly waitingCount: number
}
