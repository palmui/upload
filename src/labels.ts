import type { FileUploadLabels } from './types.js'

export const fileUploadLabels: Required<FileUploadLabels> = {
  label: 'Загрузка файлов', pick: 'Выбрать файлы', drop: 'Перетащите или выберите файлы',
  upload: 'Загрузить', remove: 'Удалить файл {name}', cancel: 'Отменить загрузку {name}',
  retry: 'Повторить загрузку {name}', progress: 'Загрузка файла {name}', queued: 'В очереди',
  selected: 'Выбран', uploading: 'Загружается…', uploaded: 'Загружен', error: 'Не удалось загрузить',
  cancelled: 'Загрузка отменена', type: 'Формат файла не поддерживается',
  size: 'Файл превышает допустимый размер', limit: 'Достигнут лимит файлов', duplicate: 'Файл уже добавлен',
  attachments: 'Вложения', imagesLabel: 'Изображения', addImages: 'Добавить изображения',
  maxSize: 'До {size} на файл', fileCount: 'Выбрано файлов: {count}',
}

export function fileLabel(text: string, file: File) {
  return text.replace('{name}', () => file.name)
}
