import { useRef, useState } from 'react'
import AuthLayout from './AuthLayout.jsx'
import FormField from './FormField.jsx'
import {
  validateCitizenLogin,
  validateEmail,
  validatePassword,
} from '../utils/validation.js'

const getInitialValues = () => ({
  email: '',
  password: '',
})

function CitizenLoginPage({ onNavigate }) {
  const [values, setValues] = useState(getInitialValues)
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const [statusMessage, setStatusMessage] = useState('')

  const emailRef = useRef(null)
  const passwordRef = useRef(null)

  const getFieldError = (field, nextValues) => {
    if (field === 'email') return validateEmail(nextValues.email, 'Email address')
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
    const validationErrors = validateCitizenLogin(values)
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
      'Form validation passed. Backend authentication is not connected yet, so no credentials were sent.'
    )
  }

  return (
    <AuthLayout
      activeView="citizen-login"
      onNavigate={onNavigate}
      badge="Citizen Portal"
      title="Citizen Login"
      subtitle="Sign in to submit grievances, track case progress, and view resolution updates."
      variant="citizen"
      footerLinks={
        <div className="auth-footer-stack">
          <p>
            New to JanMitra?{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => onNavigate('citizen-register')}
            >
              Create a citizen account
            </button>
          </p>
          <p>
            Government department staff?{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => onNavigate('official-login')}
            >
              Go to Official Login
            </button>
          </p>
        </div>
      }
    >
      {statusMessage && (
        <div className="auth-status auth-status-info" role="status">
          {statusMessage}
        </div>
      )}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <FormField
          inputRef={emailRef}
          id="citizen-login-email"
          name="email"
          label="Email Address"
          type="email"
          value={values.email}
          onChange={handleChange}
          onBlur={handleBlur}
          error={errors.email}
          placeholder="Enter your email address"
          autoComplete="username"
          inputMode="email"
        />

        <FormField
          inputRef={passwordRef}
          id="citizen-login-password"
          name="password"
          label="Password"
          type="password"
          value={values.password}
          onChange={handleChange}
          onBlur={handleBlur}
          error={errors.password}
          placeholder="Enter your password"
          autoComplete="current-password"
        />

        <button type="submit" className="btn btn-primary auth-submit-btn">
          Sign In as Citizen
        </button>
      </form>
    </AuthLayout>
  )
}

export default CitizenLoginPage
