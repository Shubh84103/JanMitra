import { translateKey } from '../i18n/translations.js'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const PHONE_ALLOWED_CHARS_REGEX = /^[+\d\s()-]+$/
const OTP_REGEX = /^\d{6}$/

const defaultT = (key, params) => translateKey('en', key, params)

export function validateFullName(value, t = defaultT) {
  const trimmed = value.trim()
  if (!trimmed) {
    return t('validation.fullNameRequired')
  }
  if (trimmed.length < 2) {
    return t('validation.fullNameShort')
  }
  return ''
}

export function validateEmail(value, { isOfficial = false, required = true, t = defaultT } = {}) {
  const trimmed = value.trim()
  if (!trimmed) {
    if (!required) return ''
    return isOfficial ? t('validation.officialEmailRequired') : t('validation.emailRequired')
  }
  if (!EMAIL_REGEX.test(trimmed)) {
    return isOfficial ? t('validation.officialEmailInvalid') : t('validation.emailInvalid')
  }
  return ''
}

export function validatePhoneNumber(value, t = defaultT) {
  const trimmed = value.trim()
  if (!trimmed) {
    return t('validation.phoneRequired')
  }
  if (!PHONE_ALLOWED_CHARS_REGEX.test(trimmed)) {
    return t('validation.phoneChars')
  }
  const digitsOnly = trimmed.replace(/\D/g, '')
  if (digitsOnly.length < 10 || digitsOnly.length > 15) {
    return t('validation.phoneLength')
  }
  return ''
}

export function validateOtp(value, { otpRequested = true, t = defaultT } = {}) {
  if (!otpRequested) {
    return t('validation.otpSendFirst')
  }
  const trimmed = value.trim()
  if (!trimmed) {
    return t('validation.otpRequired')
  }
  if (!OTP_REGEX.test(trimmed)) {
    return t('validation.otpInvalid')
  }
  return ''
}

export function validatePassword(value, t = defaultT) {
  if (!value) {
    return t('validation.passwordRequired')
  }
  return ''
}

export function validateCitizenRegistration(values, { otpRequested = false, t = defaultT } = {}) {
  const errors = {}
  const fullNameError = validateFullName(values.fullName, t)
  const phoneError = validatePhoneNumber(values.phone, t)
  const emailError = validateEmail(values.email, { required: false, t })
  const otpError = validateOtp(values.otp, { otpRequested, t })

  if (fullNameError) errors.fullName = fullNameError
  if (phoneError) errors.phone = phoneError
  if (emailError) errors.email = emailError
  if (otpError) errors.otp = otpError

  return errors
}

export function validateCitizenLogin(values, { otpRequested = false, t = defaultT } = {}) {
  const errors = {}
  const phoneError = validatePhoneNumber(values.phone, t)
  const otpError = validateOtp(values.otp, { otpRequested, t })

  if (phoneError) errors.phone = phoneError
  if (otpError) errors.otp = otpError

  return errors
}

export function validateOfficialLogin(values, t = defaultT) {
  const errors = {}
  const emailError = validateEmail(values.email, { isOfficial: true, required: true, t })
  const passwordError = validatePassword(values.password, t)

  if (emailError) errors.email = emailError
  if (passwordError) errors.password = passwordError

  return errors
}

const UID_REGEX = /^[A-Za-z0-9]{8,}$/

export function validateUid(value) {
  const raw = String(value || '')
  if (!raw.trim()) {
    return 'Government Unique ID (UID) is required.'
  }
  if (!UID_REGEX.test(raw)) {
    return 'UID must contain at least 8 letters or numbers. Special characters and spaces are not allowed.'
  }
  return ''
}

export function validateOfficialUidLogin(values, t = defaultT) {
  const errors = {}
  const uidError = validateUid(values.uid)
  const passwordError = validatePassword(values.password, t)

  if (uidError) errors.uid = uidError
  if (passwordError) errors.password = passwordError

  return errors
}
