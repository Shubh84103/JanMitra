import { useRef, useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext.jsx'
import { loginHodWithUid, saveOfficialSession } from '../utils/authApi.js'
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

function HodLoginPage({ onNavigate }) {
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
      const result = await loginHodWithUid({
        uid: values.uid.trim(),
        password: values.password,
      })

      if (!result.ok) {
        setErrorMessage(result.message || 'HOD sign-in failed.')
        return
      }

      saveOfficialSession(result.data?.data || {})
      onNavigate('hod-dashboard')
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
      activeView="hod-login"
      onNavigate={onNavigate}
      badge="Head of Department Portal"
      title="HOD Login"
      subtitle="Secure access for Heads of Departments to monitor departmental grievance performance, review escalated complaints and manage department officials."
      variant="hod"
      integrationNote="Connected to JanMitra backend HOD UID authentication (/api/auth/hod/login)."
      footerLinks={
        <div className="auth-footer-stack">
          <p>
            Departmental Official?{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => onNavigate('official-login')}
            >
              Sign in via Official Login
            </button>
          </p>
          <p>
            Looking for the citizen portal?{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => onNavigate('citizen-login')}
            >
              Go to Citizen Login
            </button>
          </p>
        </div>
      }
    >
      <div className="auth-official-notice">
        Authorized Heads of Departments only. Enter your government-issued HOD Unique ID (UID) and password.
        <br />
        <strong>Demo HOD Credentials:</strong> UID <code>HODUSER123</code> · Password <code>HOD@123</code>
      </div>

      {errorMessage && (
        <div className="auth-status auth-status-error" role="alert">
          {errorMessage}
        </div>
      )}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <FormField
          inputRef={uidRef}
          id="hod-login-uid"
          name="uid"
          label="Government Unique ID (UID)"
          type="text"
          value={values.uid}
          onChange={handleChange}
          onBlur={handleBlur}
          error={visibleErrors.uid}
          placeholder="e.g. HODUSER123"
          autoComplete="username"
        />

        <FormField
          inputRef={passwordRef}
          id="hod-login-password"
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
          {submitting ? 'Signing In...' : 'Sign In as HOD'}
        </button>
      </form>
    </AuthLayout>
  )
}

export default HodLoginPage
