export const MAX_PHOTO_SIZE_BYTES = 5 * 1024 * 1024
export const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png']
export const ALLOWED_PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.png']

export function validateGrievanceForm(values) {
  const errors = {}

  const title = values.title.trim()
  if (!title) {
    errors.title = 'Grievance title is required.'
  } else if (title.length < 5) {
    errors.title = 'Please enter a title with at least 5 characters.'
  }

  const description = values.description.trim()
  if (!description) {
    errors.description = 'Detailed description is required.'
  } else if (description.length < 15) {
    errors.description = 'Please provide at least 15 characters describing the issue.'
  }

  if (!values.category) {
    errors.category = 'Please select a grievance category.'
  }

  if (!values.state.trim()) {
    errors.state = 'State is required.'
  }

  if (!values.district.trim()) {
    errors.district = 'District is required.'
  }

  if (!values.city.trim()) {
    errors.city = 'City or town is required.'
  }

  const address = values.address.trim()
  if (!address) {
    errors.address = 'Complete address is required.'
  } else if (address.length < 8) {
    errors.address = 'Please enter a more specific address or landmark.'
  }

  return errors
}

export function validatePhotoFile(file) {
  if (!file) {
    return ''
  }

  const lowerName = file.name.toLowerCase()
  const hasAllowedExtension = ALLOWED_PHOTO_EXTENSIONS.some((ext) =>
    lowerName.endsWith(ext)
  )
  const hasAllowedMime = ALLOWED_PHOTO_TYPES.includes(file.type)

  if (!hasAllowedMime || !hasAllowedExtension) {
    return 'Unsupported file format. Please upload a JPG, JPEG, or PNG image.'
  }

  if (file.size > MAX_PHOTO_SIZE_BYTES) {
    return 'File size exceeds the 5 MB limit. Please select a smaller image.'
  }

  return ''
}

export function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}
