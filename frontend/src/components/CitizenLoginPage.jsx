import { useRef, useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext.jsx'
import AuthLayout from './AuthLayout.jsx'
import FormField from './FormField.jsx'
import {
  validateCitizenLogin,
  validateOtp,
  validatePhoneNumber,
} from '../utils/validation.js'

const getInitialValues = () => ({
  phone: '',
  otp: '',
})

function CitizenLoginPage({ onNavigate }) {
  const { t } = useLanguage()
  const [values, setValues] = useState(getInitialValues)
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const [otpRequested, setOtpRequested] = useState(false)
  const [statusMessage, setStatusMessage] = useState('')
  const [otpInfoKey, setOtpInfoKey] = useState('')

  const phoneRef = useRef(null)
  const otpRef = useRef(null)

  const getFieldError = (field, nextValues) => {
    if (field === 'phone') return validatePhoneNumber(nextValues.phone, t)
    if (field === 'otp') return validateOtp(nextValues.otp, { otpRequested: true, t })
    return ''
  }

  const handleChange = (event) => {
    const { name, value } = event.target
    const sanitizedValue = name === 'otp' ? value.replace(/\D/g, '') : value
    const nextValues = { ...values, [name]: sanitizedValue }
    setValues(nextValues)
    setStatusMessage('')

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

  const handleSendOtp = () => {
    const phoneError = validatePhoneNumber(values.phone, t)
    setTouched((prev) => ({ ...prev, phone: true }))
    if (phoneError) {
      setErrors((prev) => ({ ...prev, phone: phoneError }))
      phoneRef.current?.focus()
      return
    }

    setErrors((prev) => ({ ...prev, phone: '', otp: '' }))
    setOtpRequested(true)
    setOtpInfoKey('demo')
    setStatusMessage('')
    setTimeout(() => otpRef.current?.focus(), 0)
  }

  const handleSubmit = (event) => {
    event.preventDefault()
    const validationErrors = validateCitizenLogin(values, { otpRequested: true, t })
    setTouched({ phone: true, otp: true })
    setErrors(validationErrors)

    if (Object.keys(validationErrors).length > 0) {
      setStatusMessage('')
      if (validationErrors.phone) {
        phoneRef.current?.focus()
      } else if (validationErrors.otp) {
        otpRef.current?.focus()
      }
      return
    }

    sessionStorage.setItem(
      'janmitra_user',
      JSON.stringify({
        phone: values.phone.trim(),
        role: 'citizen',
        demoMode: true,
      })
    )
    setOtpInfoKey('')
    setStatusMessage('Demo login successful! Opening Citizen Dashboard...')
    onNavigate('dashboard')
  }

  // Re-evaluate visible error messages immediately when language switches.
  const visibleErrors = {
    phone: touched.phone && errors.phone ? validatePhoneNumber(values.phone, t) : '',
    otp: touched.otp && errors.otp ? validateOtp(values.otp, { otpRequested: true, t }) : '',
  }

  return (
    <AuthLayout
      activeView="citizen-login"
      onNavigate={onNavigate}
      badge={t('brand.citizenPortal')}
      title={t('auth.citizenLogin.title')}
      subtitle={t('auth.citizenLogin.subtitle')}
      variant="citizen"
      footerLinks={
        <div className="auth-footer-stack">
          <p>
            {t('auth.citizenLogin.newPrompt')}{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => onNavigate('citizen-register')}
            >
              {t('auth.citizenLogin.registerLink')}
            </button>
          </p>
          <p>
            {t('auth.citizenLogin.officialPrompt')}{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => onNavigate('official-login')}
            >
              {t('auth.citizenLogin.officialLink')}
            </button>
          </p>
        </div>
      }
    >
      <div className="auth-official-notice">
        {t('auth.otpInstructions')}
      </div>

      {otpInfoKey && !statusMessage && (
        <div className="auth-status auth-status-otp" role="status">
          Demo login mode: enter any 6-digit numeric OTP (for example, 123456) and click Verify OTP &amp; Sign In.
        </div>
      )}

      {statusMessage && (
        <div className="auth-status auth-status-info" role="status">
          {statusMessage}
        </div>
      )}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <FormField
          inputRef={phoneRef}
          id="citizen-login-phone"
          name="phone"
          label={t('auth.citizenLogin.phoneLabel')}
          type="tel"
          value={values.phone}
          onChange={handleChange}
          onBlur={handleBlur}
          error={visibleErrors.phone}
          hint={t('auth.citizenLogin.phoneHint')}
          placeholder={t('auth.citizenLogin.phonePlaceholder')}
          autoComplete="tel"
          inputMode="tel"
        />

        <div className="auth-otp-actions">
          <button
            type="button"
            className="btn btn-secondary btn-action auth-send-otp-btn"
            onClick={handleSendOtp}
          >
            {otpRequested ? t('auth.resendOtp') : t('auth.sendOtp')}
          </button>
        </div>

        <FormField
          inputRef={otpRef}
          id="citizen-login-otp"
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
        />

        <button type="submit" className="btn btn-primary auth-submit-btn">
          {t('auth.citizenLogin.submitBtn')}
        </button>
      </form>
    </AuthLayout>
  )
}

export default CitizenLoginPage
