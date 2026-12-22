const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const PHONE_ALLOWED_CHARS_REGEX = /^[+\d\s()-]+$/
const MIN_PASSWORD_LENGTH = 8

export function validateFullName(value) {
  const trimmed = value.trim()
  if (!trimmed) {
    return 'Full name is required.'
  }
  if (trimmed.length < 2) {
    return 'Please enter at least 2 characters.'
  }
  return ''
}

export function validateEmail(value, label = 'Email address') {
  const trimmed = value.trim()
  if (!trimmed) {
    return `${label} is required.`
  }
  if (!EMAIL_REGEX.test(trimmed)) {
    return `Please enter a valid ${label.toLowerCase()}.`
  }
  return ''
}

export function validatePhoneNumber(value) {
  const trimmed = value.trim()
  if (!trimmed) {
    return 'Phone number is required.'
  }
  if (!PHONE_ALLOWED_CHARS_REGEX.test(trimmed)) {
    return 'Phone number may contain only digits, spaces, +, -, and parentheses.'
  }
  const digitsOnly = trimmed.replace(/\D/g, '')
  if (digitsOnly.length < 10 || digitsOnly.length > 15) {
    return 'Please enter a valid phone number (10 to 15 digits).'
  }
  return ''
}

export function validatePassword(value, { requireMinLength = true } = {}) {
  if (!value) {
    return 'Password is required.'
  }
  if (requireMinLength && value.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`
  }
  return ''
}

export function validateConfirmPassword(value, password) {
  if (!value) {
    return 'Please confirm your password.'
  }
  if (value !== password) {
    return 'Passwords do not match.'
  }
  return ''
}

export function validateCitizenRegistration(values) {
  const errors = {}
  const fullNameError = validateFullName(values.fullName)
  const emailError = validateEmail(values.email, 'Email address')
  const phoneError = validatePhoneNumber(values.phone)
  const passwordError = validatePassword(values.password, { requireMinLength: true })
  const confirmPasswordError = validateConfirmPassword(values.confirmPassword, values.password)

  if (fullNameError) errors.fullName = fullNameError
  if (emailError) errors.email = emailError
  if (phoneError) errors.phone = phoneError
  if (passwordError) errors.password = passwordError
  if (confirmPasswordError) errors.confirmPassword = confirmPasswordError

  return errors
}

export function validateCitizenLogin(values) {
  const errors = {}
  const emailError = validateEmail(values.email, 'Email address')
  const passwordError = validatePassword(values.password, { requireMinLength: false })

  if (emailError) errors.email = emailError
  if (passwordError) errors.password = passwordError

  return errors
}

export function validateOfficialLogin(values) {
  const errors = {}
  const emailError = validateEmail(values.email, 'Official email')
  const passwordError = validatePassword(values.password, { requireMinLength: false })

  if (emailError) errors.email = emailError
  if (passwordError) errors.password = passwordError

  return errors
}
