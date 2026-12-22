import { translateKey } from '../i18n/translations.js'

export const MAX_PHOTO_SIZE_BYTES = 5 * 1024 * 1024
export const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png']
export const ALLOWED_PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.png']

const defaultT = (key, params) => translateKey('en', key, params)

export function validateGrievanceForm(values, t = defaultT) {
  const errors = {}

  const title = values.title.trim()
  if (!title) {
    errors.title = t('validation.titleRequired')
  } else if (title.length < 5) {
    errors.title = t('validation.titleShort')
  }

  const description = values.description.trim()
  if (!description) {
    errors.description = t('validation.descriptionRequired')
  } else if (description.length < 15) {
    errors.description = t('validation.descriptionShort')
  }

  if (!values.category) {
    errors.category = t('validation.categoryRequired')
  }

  if (!values.state.trim()) {
    errors.state = t('validation.stateRequired')
  }

  if (!values.district.trim()) {
    errors.district = t('validation.districtRequired')
  }

  if (!values.city.trim()) {
    errors.city = t('validation.cityRequired')
  }

  const address = values.address.trim()
  if (!address) {
    errors.address = t('validation.addressRequired')
  } else if (address.length < 8) {
    errors.address = t('validation.addressShort')
  }

  return errors
}

export function validatePhotoFile(file, t = defaultT) {
  if (!file) {
    return ''
  }

  const lowerName = file.name.toLowerCase()
  const hasAllowedExtension = ALLOWED_PHOTO_EXTENSIONS.some((ext) =>
    lowerName.endsWith(ext)
  )
  const hasAllowedMime = ALLOWED_PHOTO_TYPES.includes(file.type)

  if (!hasAllowedMime || !hasAllowedExtension) {
    return t('validation.photoUnsupported')
  }

  if (file.size > MAX_PHOTO_SIZE_BYTES) {
    return t('validation.photoTooLarge')
  }

  return ''
}

export function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}
