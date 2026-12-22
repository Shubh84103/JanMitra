import { useRef, useState } from 'react'
import AuthLayout from './AuthLayout.jsx'
import FormField from './FormField.jsx'
import {
  validateCitizenRegistration,
  validateConfirmPassword,
  validateEmail,
  validateFullName,
  validatePassword,
  validatePhoneNumber,
} from '../utils/validation.js'

const getInitialValues = () => ({
  fullName: '',
  email: '',
  phone: '',
  password: '',
  confirmPassword: '',
})

function CitizenRegisterPage({ onNavigate }) {
  const [values, setValues] = useState(getInitialValues)
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const [statusMessage, setStatusMessage] = useState('')

  const fieldRefs = {
    fullName: useRef(null),
    email: useRef(null),
    phone: useRef(null),
    password: useRef(null),
    confirmPassword: useRef(null),
  }

  const getFieldError = (field, nextValues) => {
    switch (field) {
      case 'fullName':
        return validateFullName(nextValues.fullName)
      case 'email':
        return validateEmail(nextValues.email, 'Email address')
      case 'phone':
        return validatePhoneNumber(nextValues.phone)
      case 'password':
        return validatePassword(nextValues.password, { requireMinLength: true })
      case 'confirmPassword':
        return validateConfirmPassword(nextValues.confirmPassword, nextValues.password)
      default:
        return ''
    }
  }

  const handleChange = (event) => {
    const { name, value } = event.target
    const nextValues = { ...values, [name]: value }
    setValues(nextValues)
    setStatusMessage('')

    if (touched[name]) {
      setErrors((prev) => {
        const updated = { ...prev, [name]: getFieldError(name, nextValues) }
        if (name === 'password' && touched.confirmPassword) {
          updated.confirmPassword = validateConfirmPassword(
            nextValues.confirmPassword,
            nextValues.password
          )
        }
        return updated
      })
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
    const validationErrors = validateCitizenRegistration(values)
    setTouched({
      fullName: true,
      email: true,
      phone: true,
      password: true,
      confirmPassword: true,
    })
    setErrors(validationErrors)

    const fieldOrder = ['fullName', 'email', 'phone', 'password', 'confirmPassword']
    const firstInvalid = fieldOrder.find((field) => validationErrors[field])
    if (firstInvalid) {
      setStatusMessage('')
      fieldRefs[firstInvalid].current?.focus()
      return
    }

    setStatusMessage(
      'Form validation passed. Backend registration is not connected yet, so no account was created.'
    )
  }

  return (
    <AuthLayout
      activeView="citizen-register"
      onNavigate={onNavigate}
      badge="Citizen Portal"
      title="Citizen Registration"
      subtitle="Create your JanMitra account to file civic grievances and receive status updates."
      variant="citizen"
      footerLinks={
        <div className="auth-footer-stack">
          <p>
            Already have an account?{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => onNavigate('citizen-login')}
            >
              Sign in as Citizen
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
          inputRef={fieldRefs.fullName}
          id="citizen-register-name"
          name="fullName"
          label="Full Name"
          type="text"
          value={values.fullName}
          onChange={handleChange}
          onBlur={handleBlur}
          error={errors.fullName}
          placeholder="Enter your full name"
          autoComplete="name"
        />

        <FormField
          inputRef={fieldRefs.email}
          id="citizen-register-email"
          name="email"
          label="Email Address"
          type="email"
          value={values.email}
          onChange={handleChange}
          onBlur={handleBlur}
          error={errors.email}
          placeholder="Enter your email address"
          autoComplete="email"
          inputMode="email"
        />

        <FormField
          inputRef={fieldRefs.phone}
          id="citizen-register-phone"
          name="phone"
          label="Phone Number"
          type="tel"
          value={values.phone}
          onChange={handleChange}
          onBlur={handleBlur}
          error={errors.phone}
          hint="Include 10 to 15 digits (optional + country code)."
          placeholder="Enter your phone number"
          autoComplete="tel"
          inputMode="tel"
        />

        <div className="auth-form-row">
          <FormField
            inputRef={fieldRefs.password}
            id="citizen-register-password"
            name="password"
            label="Password"
            type="password"
            value={values.password}
            onChange={handleChange}
            onBlur={handleBlur}
            error={errors.password}
            hint="At least 8 characters."
            placeholder="Create a password"
            autoComplete="new-password"
          />

          <FormField
            inputRef={fieldRefs.confirmPassword}
            id="citizen-register-confirm-password"
            name="confirmPassword"
            label="Confirm Password"
            type="password"
            value={values.confirmPassword}
            onChange={handleChange}
            onBlur={handleBlur}
            error={errors.confirmPassword}
            placeholder="Re-enter password"
            autoComplete="new-password"
          />
        </div>

        <button type="submit" className="btn btn-primary auth-submit-btn">
          Create Citizen Account
        </button>
      </form>
    </AuthLayout>
  )
}

export default CitizenRegisterPage
