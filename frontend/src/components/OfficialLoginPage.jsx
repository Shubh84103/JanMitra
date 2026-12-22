import { useRef, useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext.jsx'
import AuthLayout from './AuthLayout.jsx'
import FormField from './FormField.jsx'
import {
  validateEmail,
  validateOfficialLogin,
  validatePassword,
} from '../utils/validation.js'

const getInitialValues = () => ({
  email: '',
  password: '',
})

function OfficialLoginPage({ onNavigate }) {
  const { t } = useLanguage()
  const [values, setValues] = useState(getInitialValues)
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const [statusMessage, setStatusMessage] = useState('')

  const emailRef = useRef(null)
  const passwordRef = useRef(null)

  const getFieldError = (field, nextValues) => {
    if (field === 'email') {
      return validateEmail(nextValues.email, { isOfficial: true, required: true, t })
    }
    if (field === 'password') return validatePassword(nextValues.password, t)
    return ''
  }

  const handleChange = (event) => {
    const { name, value } = event.target
    const nextValues = { ...values, [name]: value }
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

  const handleSubmit = (event) => {
    event.preventDefault()
    const validationErrors = validateOfficialLogin(values, t)
    setTouched({ email: true, password: true })
    setErrors(validationErrors)

    if (Object.keys(validationErrors).length > 0) {
      setStatusMessage('')
      if (validationErrors.email) {
        emailRef.current?.focus()
      } else if (validationErrors.password) {
        passwordRef.current?.focus()
      }
      return
    }

    setStatusMessage(t('auth.officialLogin.validationSuccess'))
  }

  const visibleErrors = {
    email:
      touched.email && errors.email
        ? validateEmail(values.email, { isOfficial: true, required: true, t })
        : '',
    password: touched.password && errors.password ? validatePassword(values.password, t) : '',
  }

  return (
    <AuthLayout
      activeView="official-login"
      onNavigate={onNavigate}
      badge={t('brand.officialPortal')}
      title={t('auth.officialLogin.title')}
      subtitle={t('auth.officialLogin.subtitle')}
      variant="official"
      footerLinks={
        <div className="auth-footer-stack">
          <p>
            {t('auth.officialLogin.citizenPrompt')}{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => onNavigate('citizen-login')}
            >
              {t('auth.officialLogin.citizenLink')}
            </button>
          </p>
          <p>
            {t('auth.officialLogin.needAccountPrompt')}{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => onNavigate('citizen-register')}
            >
              {t('auth.officialLogin.registerLink')}
            </button>
          </p>
          <p>
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => onNavigate('official-review')}
            >
              {t('review.openReviewLink')}
            </button>
          </p>
        </div>
      }
    >
      <div className="auth-official-notice">
        {t('auth.officialLogin.notice')}
      </div>

      {statusMessage && (
        <div className="auth-status auth-status-info" role="status">
          {statusMessage}
        </div>
      )}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <FormField
          inputRef={emailRef}
          id="official-login-email"
          name="email"
          label={t('auth.officialLogin.emailLabel')}
          type="email"
          value={values.email}
          onChange={handleChange}
          onBlur={handleBlur}
          error={visibleErrors.email}
          placeholder={t('auth.officialLogin.emailPlaceholder')}
          autoComplete="username"
          inputMode="email"
        />

        <FormField
          inputRef={passwordRef}
          id="official-login-password"
          name="password"
          label={t('auth.officialLogin.passwordLabel')}
          type="password"
          value={values.password}
          onChange={handleChange}
          onBlur={handleBlur}
          error={visibleErrors.password}
          placeholder={t('auth.officialLogin.passwordPlaceholder')}
          autoComplete="current-password"
        />

        <button type="submit" className="btn btn-primary auth-submit-btn auth-submit-official">
          {t('auth.officialLogin.submitBtn')}
        </button>
      </form>
    </AuthLayout>
  )
}

export default OfficialLoginPage
