import { useRef, useState } from 'react'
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
  const [values, setValues] = useState(getInitialValues)
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const [statusMessage, setStatusMessage] = useState('')

  const emailRef = useRef(null)
  const passwordRef = useRef(null)

  const getFieldError = (field, nextValues) => {
    if (field === 'email') return validateEmail(nextValues.email, 'Official email')
    if (field === 'password') return validatePassword(nextValues.password, { requireMinLength: false })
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
    const validationErrors = validateOfficialLogin(values)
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

    setStatusMessage(
      'Form validation passed. Backend official authentication is not connected yet, so no credentials were sent.'
    )
  }

  return (
    <AuthLayout
      activeView="official-login"
      onNavigate={onNavigate}
      badge="Government Official Portal"
      title="Official Login"
      subtitle="Restricted sign-in for authorized municipal and department officers managing assigned grievances."
      variant="official"
      footerLinks={
        <div className="auth-footer-stack">
          <p>
            Looking to submit a personal grievance?{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => onNavigate('citizen-login')}
            >
              Citizen Login
            </button>
          </p>
          <p>
            Need a citizen account?{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => onNavigate('citizen-register')}
            >
              Register as Citizen
            </button>
          </p>
        </div>
      }
    >
      <div className="auth-official-notice">
        Use your authorized department email address. Citizen registration accounts cannot
        access the official triage workspace.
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
          label="Official Email"
          type="email"
          value={values.email}
          onChange={handleChange}
          onBlur={handleBlur}
          error={errors.email}
          placeholder="Enter your official email"
          autoComplete="username"
          inputMode="email"
        />

        <FormField
          inputRef={passwordRef}
          id="official-login-password"
          name="password"
          label="Password"
          type="password"
          value={values.password}
          onChange={handleChange}
          onBlur={handleBlur}
          error={errors.password}
          placeholder="Enter your official password"
          autoComplete="current-password"
        />

        <button type="submit" className="btn btn-primary auth-submit-btn auth-submit-official">
          Sign In as Official
        </button>
      </form>
    </AuthLayout>
  )
}

export default OfficialLoginPage
