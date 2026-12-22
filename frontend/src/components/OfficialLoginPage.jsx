import { useRef, useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext.jsx'
import { loginOfficialWithUid, saveOfficialSession } from '../utils/authApi.js'
import {
  validateOfficialUidLogin,
  validatePassword,
  validateUid,
} from '../utils/validation.js'
import AuthLayout from './AuthLayout.jsx'
import FormField from './FormField.jsx'

const getInitialValues = () => ({
  uid: '',
  password: '',
})

function OfficialLoginPage({ onNavigate }) {
  const { t } = useLanguage()
  const [values, setValues] = useState(getInitialValues)
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  const uidRef = useRef(null)
  const passwordRef = useRef(null)

  const getFieldError = (field, nextValues) => {
    if (field === 'uid') return validateUid(nextValues.uid)
    if (field === 'password') return validatePassword(nextValues.password, t)
    return ''
  }

  const handleChange = (event) => {
    const { name, value } = event.target
    const nextValues = { ...values, [name]: value }
    setValues(nextValues)
    setErrorMessage('')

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

  const handleSubmit = async (event) => {
    event.preventDefault()
    const validationErrors = validateOfficialUidLogin(values, t)
    setTouched({ uid: true, password: true })
    setErrors(validationErrors)

    if (Object.keys(validationErrors).length > 0) {
      setErrorMessage('')
      if (validationErrors.uid) {
        uidRef.current?.focus()
      } else if (validationErrors.password) {
        passwordRef.current?.focus()
      }
      return
    }

    setSubmitting(true)
    setErrorMessage('')

    try {
      const result = await loginOfficialWithUid({
        uid: values.uid.trim(),
        password: values.password,
      })

      if (!result.ok) {
        setErrorMessage(result.message || 'Official sign-in failed.')
        return
      }

      saveOfficialSession(result.data?.data || {})
      onNavigate('official-dashboard')
    } catch {
      setErrorMessage('Unexpected error while signing in. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const visibleErrors = {
    uid: touched.uid && errors.uid ? validateUid(values.uid) : '',
    password: touched.password && errors.password ? validatePassword(values.password, t) : '',
  }

  return (
    <AuthLayout
      activeView="official-login"
      onNavigate={onNavigate}
      badge={t('brand.officialPortal')}
      title="Official Login"
      subtitle="Login for authorized government officials to manage and resolve citizen grievances assigned to your department."
      variant="official"
      integrationNote="Connected to JanMitra backend Official UID authentication (/api/auth/official/login)."
      footerLinks={
        <div className="auth-footer-stack">
          <p>
            Department Head?{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => onNavigate('hod-login')}
            >
              Sign in via HOD Login
            </button>
          </p>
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
        </div>
      }
    >
      <div className="auth-official-notice">
        Enter your government-provided Unique ID (UID) and password. Citizen and HOD accounts cannot sign in through this portal.
        <br />
        <strong>Demo Official Credentials:</strong> UID <code>OFFICIAL123</code> · Password <code>Official@123</code>
      </div>

      {errorMessage && (
        <div className="auth-status auth-status-error" role="alert">
          {errorMessage}
        </div>
      )}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <FormField
          inputRef={uidRef}
          id="official-login-uid"
          name="uid"
          label="Government Unique ID (UID)"
          type="text"
          value={values.uid}
          onChange={handleChange}
          onBlur={handleBlur}
          error={visibleErrors.uid}
          placeholder="e.g. OFFICIAL123"
          autoComplete="username"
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
          placeholder="Enter your password"
          autoComplete="current-password"
        />

        <button
          type="submit"
          className="btn btn-primary auth-submit-btn auth-submit-official"
          disabled={submitting}
        >
          {submitting ? 'Signing In...' : 'Sign In as Official'}
        </button>
      </form>
    </AuthLayout>
  )
}

export default OfficialLoginPage
