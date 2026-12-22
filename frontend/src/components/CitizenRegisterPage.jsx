import { useEffect, useRef, useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext.jsx'
import { sendRegistrationOtp, verifyRegistrationOtp } from '../utils/authApi.js'
import {
  validateCitizenRegistration,
  validateEmail,
  validateFullName,
  validateOtp,
  validatePhoneNumber,
} from '../utils/validation.js'
import AuthLayout from './AuthLayout.jsx'
import FormField from './FormField.jsx'

const getInitialValues = () => ({
  fullName: '',
  phone: '',
  email: '',
  otp: '',
})

function mapApiError(result, t) {
  const code = result.code || 'INTERNAL_SERVER_ERROR'
  if (code === 'OTP_COOLDOWN') {
    return t('auth.otpErrors.OTP_COOLDOWN', { seconds: result.retryAfterSeconds ?? 60 })
  }
  if (code === 'OTP_INVALID') {
    return t('auth.otpErrors.OTP_INVALID', { remaining: result.attemptsRemaining ?? 0 })
  }
  const key = `auth.otpErrors.${code}`
  const translated = t(key)
  if (translated !== key) {
    return translated
  }
  return result.message || t('auth.otpErrors.INTERNAL_SERVER_ERROR')
}

function CitizenRegisterPage({ onNavigate }) {
  const { t } = useLanguage()
  const [values, setValues] = useState(getInitialValues)
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const [otpRequested, setOtpRequested] = useState(false)
  const [otpSentToPhone, setOtpSentToPhone] = useState('')
  const [otpExpiryMinutes, setOtpExpiryMinutes] = useState(5)
  const [cooldownSeconds, setCooldownSeconds] = useState(0)
  const [isSendingOtp, setIsSendingOtp] = useState(false)
  const [isVerifying, setIsVerifying] = useState(false)
  const [feedback, setFeedback] = useState({ type: '', code: '', params: {}, rawMessage: '' })

  const fieldRefs = {
    fullName: useRef(null),
    phone: useRef(null),
    email: useRef(null),
    otp: useRef(null),
  }

  useEffect(() => {
    if (cooldownSeconds <= 0) return undefined
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [cooldownSeconds])

  const getFieldError = (field, nextValues, nextOtpRequested = otpRequested) => {
    switch (field) {
      case 'fullName':
        return validateFullName(nextValues.fullName, t)
      case 'phone':
        return validatePhoneNumber(nextValues.phone, t)
      case 'email':
        return validateEmail(nextValues.email, { required: false, t })
      case 'otp':
        return validateOtp(nextValues.otp, { otpRequested: nextOtpRequested, t })
      default:
        return ''
    }
  }

  const handleChange = (event) => {
    const { name, value } = event.target
    const sanitizedValue = name === 'otp' ? value.replace(/\D/g, '').slice(0, 6) : value
    const nextValues = { ...values, [name]: sanitizedValue }
    setValues(nextValues)
    setFeedback({ type: '', code: '', params: {}, rawMessage: '' })

    if (name === 'phone' && otpRequested && value !== values.phone) {
      setOtpRequested(false)
      setOtpSentToPhone('')
      setValues((prev) => ({ ...prev, phone: sanitizedValue, otp: '' }))
      setErrors((prev) => ({ ...prev, otp: '' }))
    }

    if (touched[name]) {
      setErrors((prev) => ({
        ...prev,
        [name]: getFieldError(name, nextValues),
      }))
    }
  }

  const handleBlur = (event) => {
    const { name } = event.target
    setTouched((prev) => ({ ...prev, [name]: true }))
    setErrors((prev) => ({
      ...prev,
      [name]: getFieldError(name, values),
    }))
  }

  const handleSendOtp = async () => {
    if (isSendingOtp || cooldownSeconds > 0) return

    const phoneError = validatePhoneNumber(values.phone, t)
    setTouched((prev) => ({ ...prev, phone: true }))
    if (phoneError) {
      setErrors((prev) => ({ ...prev, phone: phoneError }))
      setFeedback({ type: '', code: '', params: {}, rawMessage: '' })
      fieldRefs.phone.current?.focus()
      return
    }

    setIsSendingOtp(true)
    setFeedback({ type: '', code: '', params: {}, rawMessage: '' })

    const result = await sendRegistrationOtp(values.phone)
    setIsSendingOtp(false)

    if (!result.ok) {
      if (result.code === 'OTP_COOLDOWN' && result.retryAfterSeconds) {
        setCooldownSeconds(result.retryAfterSeconds)
      }
      setFeedback({
        type: 'error',
        code: result.code || 'INTERNAL_SERVER_ERROR',
        params: {
          seconds: result.retryAfterSeconds ?? 60,
          remaining: result.attemptsRemaining ?? 0,
        },
        rawMessage: result.message || '',
      })
      return
    }

    const expiryMinutes = Math.max(1, Math.round((result.data?.expiresInSeconds || 300) / 60))
    const nextCooldown = result.data?.cooldownSeconds || 60
    const normalizedPhone = result.data?.phone || values.phone.trim()

    setOtpRequested(true)
    setOtpSentToPhone(normalizedPhone)
    setOtpExpiryMinutes(expiryMinutes)
    setCooldownSeconds(nextCooldown)
    setErrors((prev) => ({ ...prev, phone: '', otp: '' }))
    setFeedback({
      type: 'success',
      code: 'OTP_SENT',
      params: { phone: normalizedPhone, minutes: expiryMinutes },
      rawMessage: '',
    })
    setTimeout(() => fieldRefs.otp.current?.focus(), 0)
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (isVerifying) return

    const validationErrors = validateCitizenRegistration(values, { otpRequested, t })
    setTouched({
      fullName: true,
      phone: true,
      email: true,
      otp: true,
    })
    setErrors(validationErrors)

    const fieldOrder = ['fullName', 'phone', 'email', 'otp']
    const firstInvalid = fieldOrder.find((field) => validationErrors[field])
    if (firstInvalid) {
      setFeedback({ type: '', code: '', params: {}, rawMessage: '' })
      fieldRefs[firstInvalid].current?.focus()
      return
    }

    setIsVerifying(true)
    setFeedback({ type: '', code: '', params: {}, rawMessage: '' })

    const result = await verifyRegistrationOtp({
      fullName: values.fullName.trim(),
      phone: values.phone.trim(),
      email: values.email.trim(),
      otp: values.otp.trim(),
    })
    setIsVerifying(false)

    if (!result.ok) {
      setFeedback({
        type: 'error',
        code: result.code || 'INTERNAL_SERVER_ERROR',
        params: {
          remaining: result.attemptsRemaining ?? 0,
        },
        rawMessage: result.message || '',
      })
      if (result.code === 'OTP_EXPIRED' || result.code === 'OTP_MAX_ATTEMPTS') {
        setOtpRequested(false)
      }
      return
    }

    const verifiedPhone = result.data?.user?.phone || otpSentToPhone || values.phone.trim()
    setFeedback({
      type: 'info',
      code: 'OTP_VERIFIED_PENDING_DB',
      params: { phone: verifiedPhone },
      rawMessage: '',
    })
  }

  const visibleErrors = {
    fullName: touched.fullName && errors.fullName ? validateFullName(values.fullName, t) : '',
    phone: touched.phone && errors.phone ? validatePhoneNumber(values.phone, t) : '',
    email:
      touched.email && errors.email
        ? validateEmail(values.email, { required: false, t })
        : '',
    otp: touched.otp && errors.otp ? validateOtp(values.otp, { otpRequested, t }) : '',
  }

  let renderedFeedback = ''
  if (feedback.code === 'OTP_SENT') {
    renderedFeedback = t('auth.otpSentLive', {
      phone: feedback.params.phone || otpSentToPhone,
      minutes: feedback.params.minutes || otpExpiryMinutes,
    })
  } else if (feedback.code === 'OTP_VERIFIED_PENDING_DB') {
    renderedFeedback = t('auth.otpVerifiedPendingDb', { phone: feedback.params.phone })
  } else if (feedback.code) {
    renderedFeedback = mapApiError(
      {
        code: feedback.code,
        message: feedback.rawMessage,
        retryAfterSeconds: feedback.params.seconds,
        attemptsRemaining: feedback.params.remaining,
      },
      t
    )
  }

  const sendBtnLabel = isSendingOtp
    ? t('auth.sendingOtp')
    : cooldownSeconds > 0
      ? t('auth.resendOtpIn', { seconds: cooldownSeconds })
      : otpRequested
        ? t('auth.resendOtp')
        : t('auth.sendOtp')

  return (
    <AuthLayout
      activeView="citizen-register"
      onNavigate={onNavigate}
      badge={t('brand.citizenPortal')}
      title={t('auth.citizenRegister.title')}
      subtitle={t('auth.citizenRegister.subtitle')}
      variant="citizen"
      integrationNote={t('auth.registerIntegrationNote')}
      footerLinks={
        <div className="auth-footer-stack">
          <p>
            {t('auth.citizenRegister.haveAccountPrompt')}{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => onNavigate('citizen-login')}
            >
              {t('auth.citizenRegister.loginLink')}
            </button>
          </p>
          <p>
            {t('auth.citizenRegister.officialPrompt')}{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => onNavigate('official-login')}
            >
              {t('auth.citizenRegister.officialLink')}
            </button>
          </p>
        </div>
      }
    >
      <div className="auth-official-notice">
        {t('auth.otpInstructions')}
      </div>

      {renderedFeedback && (
        <div
          className={`auth-status auth-status-${feedback.type || 'info'}`}
          role={feedback.type === 'error' ? 'alert' : 'status'}
        >
          {renderedFeedback}
        </div>
      )}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <FormField
          inputRef={fieldRefs.fullName}
          id="citizen-register-name"
          name="fullName"
          label={t('auth.citizenRegister.fullNameLabel')}
          type="text"
          value={values.fullName}
          onChange={handleChange}
          onBlur={handleBlur}
          error={visibleErrors.fullName}
          placeholder={t('auth.citizenRegister.fullNamePlaceholder')}
          autoComplete="name"
        />

        <FormField
          inputRef={fieldRefs.phone}
          id="citizen-register-phone"
          name="phone"
          label={t('auth.citizenRegister.phoneLabel')}
          type="tel"
          value={values.phone}
          onChange={handleChange}
          onBlur={handleBlur}
          error={visibleErrors.phone}
          hint={t('auth.citizenRegister.phoneHint')}
          placeholder={t('auth.citizenRegister.phonePlaceholder')}
          autoComplete="tel"
          inputMode="tel"
        />

        <div className="auth-otp-actions">
          <button
            type="button"
            className="btn btn-secondary btn-action auth-send-otp-btn"
            onClick={handleSendOtp}
            disabled={isSendingOtp || cooldownSeconds > 0}
          >
            {sendBtnLabel}
          </button>
        </div>

        <FormField
          inputRef={fieldRefs.otp}
          id="citizen-register-otp"
          name="otp"
          label={t('auth.otpLabel')}
          type="text"
          value={values.otp}
          onChange={handleChange}
          onBlur={handleBlur}
          error={visibleErrors.otp}
          hint={t('auth.otpHint')}
          placeholder={t('auth.otpPlaceholder')}
          autoComplete="one-time-code"
          inputMode="numeric"
          maxLength={6}
        />

        <FormField
          inputRef={fieldRefs.email}
          id="citizen-register-email"
          name="email"
          label={t('auth.citizenRegister.emailLabel')}
          type="email"
          required={false}
          optionalLabel={t('common.optional')}
          value={values.email}
          onChange={handleChange}
          onBlur={handleBlur}
          error={visibleErrors.email}
          placeholder={t('auth.citizenRegister.emailPlaceholder')}
          autoComplete="email"
          inputMode="email"
        />

        <button
          type="submit"
          className="btn btn-primary auth-submit-btn"
          disabled={isVerifying}
        >
          {isVerifying ? t('auth.verifyingOtp') : t('auth.citizenRegister.submitBtn')}
        </button>
      </form>
    </AuthLayout>
  )
}

export default CitizenRegisterPage
