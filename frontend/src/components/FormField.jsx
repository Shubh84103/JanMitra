import { useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext.jsx'

function FormField({
  id,
  name,
  label,
  type = 'text',
  value,
  onChange,
  onBlur,
  error,
  hint,
  placeholder,
  autoComplete,
  inputMode,
  maxLength,
  required = true,
  inputRef,
  optionalLabel,
}) {
  const { t } = useLanguage()
  const [showPassword, setShowPassword] = useState(false)
  const isPasswordField = type === 'password'
  const resolvedType = isPasswordField && showPassword ? 'text' : type

  const describedByIds = []
  if (hint && !error) describedByIds.push(`${id}-hint`)
  if (error) describedByIds.push(`${id}-error`)

  return (
    <div className="auth-field">
      <label className="auth-label" htmlFor={id}>
        {label}
        {required ? (
          <span className="auth-required" aria-hidden="true">
            *
          </span>
        ) : (
          optionalLabel && (
            <span className="auth-optional"> {optionalLabel}</span>
          )
        )}
      </label>

      <div className="auth-input-wrap">
        <input
          ref={inputRef}
          id={id}
          name={name}
          type={resolvedType}
          className={`auth-input${isPasswordField ? ' auth-input-with-toggle' : ''}${error ? ' auth-input-invalid' : ''}`}
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          placeholder={placeholder}
          autoComplete={autoComplete}
          inputMode={inputMode}
          maxLength={maxLength}
          required={required}
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={describedByIds.length > 0 ? describedByIds.join(' ') : undefined}
        />

        {isPasswordField && (
          <button
            type="button"
            className="auth-password-toggle"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={
              showPassword
                ? t('auth.hideField', { field: label })
                : t('auth.showField', { field: label })
            }
            aria-pressed={showPassword}
          >
            {showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
          </button>
        )}
      </div>

      {hint && !error && (
        <p id={`${id}-hint`} className="auth-hint">
          {hint}
        </p>
      )}

      {error && (
        <p id={`${id}-error`} className="auth-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

export default FormField
