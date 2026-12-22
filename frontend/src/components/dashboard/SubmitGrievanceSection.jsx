import { useEffect, useRef, useState } from 'react'
import { GRIEVANCE_CATEGORIES } from '../../data/sampleGrievances.js'
import {
  getGeolocationErrorMessage,
  requestCurrentPosition,
  reverseGeocodeCoordinates,
} from '../../utils/geolocation.js'
import {
  formatFileSize,
  validateGrievanceForm,
  validatePhotoFile,
} from '../../utils/grievanceValidation.js'

const getInitialValues = () => ({
  title: '',
  description: '',
  category: '',
  state: '',
  district: '',
  city: '',
  address: '',
})

function SubmitGrievanceSection() {
  const [values, setValues] = useState(getInitialValues)
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const [photoFile, setPhotoFile] = useState(null)
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState('')
  const [photoError, setPhotoError] = useState('')
  const [formErrorSummary, setFormErrorSummary] = useState('')
  const [isPreviewOpen, setIsPreviewOpen] = useState(false)
  const [isConfirmed, setIsConfirmed] = useState(false)
  const [locationState, setLocationState] = useState({
    status: 'idle', // 'idle' | 'loading' | 'success' | 'warning' | 'error'
    message: '',
    coords: null,
  })

  const sectionTopRef = useRef(null)
  const fileInputRef = useRef(null)
  const geocodeAbortRef = useRef(null)
  const isMountedRef = useRef(true)
  const fieldRefs = {
    title: useRef(null),
    description: useRef(null),
    category: useRef(null),
    state: useRef(null),
    district: useRef(null),
    city: useRef(null),
    address: useRef(null),
  }

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      geocodeAbortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreviewUrl('')
      return undefined
    }
    const objectUrl = URL.createObjectURL(photoFile)
    setPhotoPreviewUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [photoFile])

  const handleChange = (event) => {
    const { name, value } = event.target
    const nextValues = { ...values, [name]: value }
    setValues(nextValues)
    setFormErrorSummary('')
    setIsConfirmed(false)

    if (touched[name]) {
      const nextErrors = validateGrievanceForm(nextValues)
      setErrors((prev) => ({
        ...prev,
        [name]: nextErrors[name] || '',
      }))
    }
  }

  const handleBlur = (event) => {
    const { name } = event.target
    setTouched((prev) => ({ ...prev, [name]: true }))
    const nextErrors = validateGrievanceForm(values)
    setErrors((prev) => ({
      ...prev,
      [name]: nextErrors[name] || '',
    }))
  }

  const handlePhotoChange = (event) => {
    const file = event.target.files?.[0]
    setFormErrorSummary('')
    setIsConfirmed(false)
    if (!file) {
      return
    }

    const validationError = validatePhotoFile(file)
    if (validationError) {
      setPhotoError(validationError)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
      return
    }

    setPhotoError('')
    setPhotoFile(file)
  }

  const handleRemovePhoto = () => {
    setPhotoFile(null)
    setPhotoError('')
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleReplacePhoto = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
      fileInputRef.current.click()
    }
  }

  const handleReset = () => {
    geocodeAbortRef.current?.abort()
    setValues(getInitialValues())
    setErrors({})
    setTouched({})
    setFormErrorSummary('')
    setIsPreviewOpen(false)
    setIsConfirmed(false)
    setLocationState({ status: 'idle', message: '', coords: null })
    handleRemovePhoto()
  }

  const handleDetectLocation = async () => {
    geocodeAbortRef.current?.abort()
    const controller = new AbortController()
    geocodeAbortRef.current = controller

    setFormErrorSummary('')
    setIsConfirmed(false)
    setLocationState({
      status: 'loading',
      message: 'Requesting GPS permission and detecting your current location...',
      coords: null,
    })

    let position
    try {
      position = await requestCurrentPosition()
    } catch (geoError) {
      if (!isMountedRef.current) return
      const message =
        geoError?.code === 'UNSUPPORTED'
          ? geoError.message
          : getGeolocationErrorMessage(geoError)
      setLocationState({
        status: 'error',
        message,
        coords: null,
      })
      return
    }

    if (!isMountedRef.current) return

    const { latitude, longitude, accuracy } = position.coords
    const coords = {
      latitude: Number(latitude.toFixed(6)),
      longitude: Number(longitude.toFixed(6)),
      accuracy: typeof accuracy === 'number' ? Math.round(accuracy) : null,
    }

    setLocationState({
      status: 'loading',
      message: 'Coordinates obtained. Looking up state, district, city, and address...',
      coords,
    })

    try {
      const detected = await reverseGeocodeCoordinates(latitude, longitude, {
        signal: controller.signal,
      })
      if (!isMountedRef.current) return

      const hasAnyField = Boolean(
        detected.state || detected.district || detected.city || detected.address
      )

      setValues((prev) => ({
        ...prev,
        state: detected.state || prev.state,
        district: detected.district || prev.district,
        city: detected.city || prev.city,
        address: detected.address || prev.address,
      }))

      // Clear validation errors on fields populated by reverse geocoding.
      setErrors((prev) => ({
        ...prev,
        state: detected.state ? '' : prev.state,
        district: detected.district ? '' : prev.district,
        city: detected.city ? '' : prev.city,
        address: detected.address ? '' : prev.address,
      }))

      if (!hasAnyField) {
        setLocationState({
          status: 'warning',
          message:
            'Coordinates were captured, but no readable address was returned. Please fill in the location fields manually.',
          coords,
        })
        return
      }

      const missingParts = [
        !detected.state && 'state',
        !detected.district && 'district',
        !detected.city && 'city/town',
        !detected.address && 'address',
      ].filter(Boolean)

      if (missingParts.length > 0) {
        setLocationState({
          status: 'warning',
          message: `Location detected. Please review and manually fill in any missing field(s): ${missingParts.join(', ')}.`,
          coords,
        })
      } else {
        setLocationState({
          status: 'success',
          message:
            'Location detected and filled below. Please review and edit the address if needed.',
          coords,
        })
      }
    } catch (err) {
      if (err?.name === 'AbortError' || !isMountedRef.current) return
      setLocationState({
        status: 'warning',
        message:
          'GPS coordinates were captured, but automatic address lookup failed. Please enter your state, district, city, and address manually below.',
        coords,
      })
    }
  }

  const focusAndScrollTo = (element) => {
    if (!element) return
    element.scrollIntoView({ behavior: 'smooth', block: 'center' })
    if (typeof element.focus === 'function') {
      element.focus({ preventScroll: true })
    }
  }

  const handleSubmit = (event) => {
    event.preventDefault()
    const validationErrors = validateGrievanceForm(values)
    setTouched({
      title: true,
      description: true,
      category: true,
      state: true,
      district: true,
      city: true,
      address: true,
    })
    setErrors(validationErrors)
    setIsConfirmed(false)

    const fieldOrder = ['title', 'category', 'description', 'state', 'district', 'city', 'address']
    const invalidFields = fieldOrder.filter((field) => validationErrors[field])
    if (invalidFields.length > 0) {
      setIsPreviewOpen(false)
      setFormErrorSummary(
        `Please fix ${invalidFields.length} required field${invalidFields.length === 1 ? '' : 's'} highlighted below before previewing.`
      )
      focusAndScrollTo(fieldRefs[invalidFields[0]].current)
      return
    }

    if (photoError) {
      setIsPreviewOpen(false)
      setFormErrorSummary('Please fix the selected photograph error before previewing.')
      focusAndScrollTo(fileInputRef.current)
      return
    }

    setFormErrorSummary('')
    setIsPreviewOpen(true)
    sectionTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const handleEditPreview = () => {
    setIsPreviewOpen(false)
    setIsConfirmed(false)
    sectionTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const handleConfirmPreview = () => {
    setIsConfirmed(true)
  }

  return (
    <div ref={sectionTopRef} className="dash-section">
      <div className="dash-section-header">
        <span className="dash-sample-pill">Frontend Prototype &middot; Not Connected to Backend</span>
        <h1 className="dash-page-title">
          {isPreviewOpen ? 'Preview Grievance Submission' : 'Submit Grievance'}
        </h1>
        <p className="dash-page-subtitle">
          {isPreviewOpen
            ? 'Review all entered complaint details before confirming this frontend prototype preview.'
            : 'Fill in the complaint details below. Form fields and photograph uploads are validated locally for preview only.'}
        </p>
      </div>

      {isPreviewOpen ? (
        <div className="dash-panel dash-preview-panel" role="region" aria-label="Grievance Submission Preview">
          <div className="dash-preview-header">
            <span className="dash-sample-pill">Frontend Preview Only &middot; Not Submitted</span>
            <h2 className="dash-preview-title">{values.title.trim()}</h2>
            <p className="dash-track-meta">Category: {values.category}</p>
          </div>

          {isConfirmed && (
            <div className="dash-notice dash-notice-confirm" role="status">
              <strong>Prototype preview confirmed.</strong> This is only a frontend preview —
              the backend submission API is not connected yet, so this grievance and any
              selected photograph were <strong>NOT</strong> uploaded or saved.
            </div>
          )}

          <div className="dash-modal-block">
            <h3 className="dash-subheading">Detailed Description</h3>
            <p className="dash-detail-copy">{values.description.trim()}</p>
          </div>

          <div className="dash-modal-block">
            <h3 className="dash-subheading">Location Details</h3>
            <dl className="dash-detail-grid">
              <div className="dash-detail-item">
                <dt>State</dt>
                <dd>{values.state.trim()}</dd>
              </div>
              <div className="dash-detail-item">
                <dt>District</dt>
                <dd>{values.district.trim()}</dd>
              </div>
              <div className="dash-detail-item">
                <dt>City / Town</dt>
                <dd>{values.city.trim()}</dd>
              </div>
              <div className="dash-detail-item">
                <dt>Complete Address</dt>
                <dd>{values.address.trim()}</dd>
              </div>
            </dl>
            {locationState.coords && (
              <p className="dash-hint">
                GPS coordinates captured: {locationState.coords.latitude},{' '}
                {locationState.coords.longitude}
                {locationState.coords.accuracy !== null &&
                  ` (±${locationState.coords.accuracy} m accuracy)`}
              </p>
            )}
          </div>

          <div className="dash-modal-block">
            <h3 className="dash-subheading">Uploaded Photograph</h3>
            {photoFile && photoPreviewUrl ? (
              <div className="dash-photo-preview-card">
                <img
                  src={photoPreviewUrl}
                  alt={`Preview of selected photograph ${photoFile.name}`}
                  className="dash-photo-preview-img"
                />
                <div className="dash-photo-preview-info">
                  <p className="dash-photo-name">{photoFile.name}</p>
                  <p className="dash-photo-meta">
                    {formatFileSize(photoFile.size)} &middot; Local preview only (not uploaded)
                  </p>
                </div>
              </div>
            ) : (
              <p className="dash-hint">No photograph attached.</p>
            )}
          </div>

          <div className="dash-form-actions">
            <button
              type="button"
              className="btn btn-primary btn-action"
              onClick={handleConfirmPreview}
            >
              Confirm
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-action"
              onClick={handleEditPreview}
            >
              Edit
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-action"
              onClick={handleReset}
            >
              Clear Form
            </button>
          </div>
        </div>
      ) : (
      <div className="dash-panel">
        {formErrorSummary && (
          <div className="dash-notice dash-notice-error" role="alert">
            {formErrorSummary}
          </div>
        )}

        <form className="dash-form" onSubmit={handleSubmit} noValidate>
          <div className="dash-form-grid-2">
            <div className="auth-field">
              <label className="auth-label" htmlFor="grievance-title">
                Grievance Title
                <span className="auth-required" aria-hidden="true">*</span>
              </label>
              <input
                ref={fieldRefs.title}
                id="grievance-title"
                name="title"
                type="text"
                className={`auth-input${errors.title ? ' auth-input-invalid' : ''}`}
                value={values.title}
                onChange={handleChange}
                onBlur={handleBlur}
                placeholder="Enter a brief summary of the issue"
                aria-invalid={errors.title ? 'true' : 'false'}
                aria-describedby={errors.title ? 'grievance-title-error' : undefined}
              />
              {errors.title && (
                <p id="grievance-title-error" className="auth-error" role="alert">
                  {errors.title}
                </p>
              )}
            </div>

            <div className="auth-field">
              <label className="auth-label" htmlFor="grievance-category">
                Category
                <span className="auth-required" aria-hidden="true">*</span>
              </label>
              <select
                ref={fieldRefs.category}
                id="grievance-category"
                name="category"
                className={`auth-input${errors.category ? ' auth-input-invalid' : ''}`}
                value={values.category}
                onChange={handleChange}
                onBlur={handleBlur}
                aria-invalid={errors.category ? 'true' : 'false'}
                aria-describedby={errors.category ? 'grievance-category-error' : undefined}
              >
                <option value="">Select a category</option>
                {GRIEVANCE_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
              {errors.category && (
                <p id="grievance-category-error" className="auth-error" role="alert">
                  {errors.category}
                </p>
              )}
            </div>
          </div>

          <div className="auth-field">
            <label className="auth-label" htmlFor="grievance-description">
              Detailed Description
              <span className="auth-required" aria-hidden="true">*</span>
            </label>
            <textarea
              ref={fieldRefs.description}
              id="grievance-description"
              name="description"
              rows="4"
              className={`auth-input dash-textarea${errors.description ? ' auth-input-invalid' : ''}`}
              value={values.description}
              onChange={handleChange}
              onBlur={handleBlur}
              placeholder="Describe the issue, how long it has been occurring, and any nearby landmark"
              aria-invalid={errors.description ? 'true' : 'false'}
              aria-describedby={errors.description ? 'grievance-description-error' : undefined}
            />
            {errors.description && (
              <p id="grievance-description-error" className="auth-error" role="alert">
                {errors.description}
              </p>
            )}
          </div>

          <fieldset className="dash-fieldset">
            <legend className="dash-legend">Location Details</legend>

            <div className="dash-detect-row">
              <div className="dash-detect-copy">
                <p className="dash-detect-title">Detect Location Automatically</p>
                <p className="dash-detect-hint">
                  Use browser GPS to fill in your state, district, city, and address. You can
                  edit every field afterward or type manually if preferred.
                </p>
              </div>
              <button
                type="button"
                className="dash-detect-btn"
                onClick={handleDetectLocation}
                disabled={locationState.status === 'loading'}
              >
                {locationState.status === 'loading' ? (
                  <>
                    <span className="dash-spinner" aria-hidden="true" />
                    <span>Detecting Location...</span>
                  </>
                ) : (
                  <>
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z" />
                      <circle cx="12" cy="11" r="2.2" />
                    </svg>
                    <span>Detect My Location</span>
                  </>
                )}
              </button>
            </div>

            {locationState.status !== 'idle' && (
              <div
                className={`dash-location-status dash-location-${locationState.status}`}
                role={locationState.status === 'error' ? 'alert' : 'status'}
              >
                <p>{locationState.message}</p>
                {locationState.coords && (
                  <p className="dash-location-coords">
                    Detected coordinates: {locationState.coords.latitude},{' '}
                    {locationState.coords.longitude}
                    {locationState.coords.accuracy !== null &&
                      ` (±${locationState.coords.accuracy} m accuracy)`}
                  </p>
                )}
              </div>
            )}

            <div className="dash-form-grid-3">
              <div className="auth-field">
                <label className="auth-label" htmlFor="grievance-state">
                  State
                  <span className="auth-required" aria-hidden="true">*</span>
                </label>
                <input
                  ref={fieldRefs.state}
                  id="grievance-state"
                  name="state"
                  type="text"
                  className={`auth-input${errors.state ? ' auth-input-invalid' : ''}`}
                  value={values.state}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  placeholder="Enter state"
                  aria-invalid={errors.state ? 'true' : 'false'}
                  aria-describedby={errors.state ? 'grievance-state-error' : undefined}
                />
                {errors.state && (
                  <p id="grievance-state-error" className="auth-error" role="alert">
                    {errors.state}
                  </p>
                )}
              </div>

              <div className="auth-field">
                <label className="auth-label" htmlFor="grievance-district">
                  District
                  <span className="auth-required" aria-hidden="true">*</span>
                </label>
                <input
                  ref={fieldRefs.district}
                  id="grievance-district"
                  name="district"
                  type="text"
                  className={`auth-input${errors.district ? ' auth-input-invalid' : ''}`}
                  value={values.district}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  placeholder="Enter district"
                  aria-invalid={errors.district ? 'true' : 'false'}
                  aria-describedby={errors.district ? 'grievance-district-error' : undefined}
                />
                {errors.district && (
                  <p id="grievance-district-error" className="auth-error" role="alert">
                    {errors.district}
                  </p>
                )}
              </div>

              <div className="auth-field">
                <label className="auth-label" htmlFor="grievance-city">
                  City / Town
                  <span className="auth-required" aria-hidden="true">*</span>
                </label>
                <input
                  ref={fieldRefs.city}
                  id="grievance-city"
                  name="city"
                  type="text"
                  className={`auth-input${errors.city ? ' auth-input-invalid' : ''}`}
                  value={values.city}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  placeholder="Enter city or town"
                  aria-invalid={errors.city ? 'true' : 'false'}
                  aria-describedby={errors.city ? 'grievance-city-error' : undefined}
                />
                {errors.city && (
                  <p id="grievance-city-error" className="auth-error" role="alert">
                    {errors.city}
                  </p>
                )}
              </div>
            </div>

            <div className="auth-field">
              <label className="auth-label" htmlFor="grievance-address">
                Complete Address
                <span className="auth-required" aria-hidden="true">*</span>
              </label>
              <input
                ref={fieldRefs.address}
                id="grievance-address"
                name="address"
                type="text"
                className={`auth-input${errors.address ? ' auth-input-invalid' : ''}`}
                value={values.address}
                onChange={handleChange}
                onBlur={handleBlur}
                placeholder="Street name, ward/block, and nearest landmark"
                aria-invalid={errors.address ? 'true' : 'false'}
                aria-describedby={errors.address ? 'grievance-address-error' : undefined}
              />
              {errors.address && (
                <p id="grievance-address-error" className="auth-error" role="alert">
                  {errors.address}
                </p>
              )}
            </div>
          </fieldset>

          <div className="auth-field">
            <label className="auth-label" htmlFor="grievance-photo">
              Photograph <span className="dash-optional-tag">(Optional)</span>
            </label>
            <input
              ref={fileInputRef}
              id="grievance-photo"
              name="photo"
              type="file"
              accept=".jpg,.jpeg,.png,image/jpeg,image/png"
              className="dash-file-input"
              onChange={handlePhotoChange}
              aria-invalid={photoError ? 'true' : 'false'}
              aria-describedby={photoError ? 'grievance-photo-error' : 'grievance-photo-hint'}
            />
            <p id="grievance-photo-hint" className="auth-hint">
              Accepted formats: JPG, JPEG, or PNG. Maximum file size: 5 MB.
            </p>
            {photoError && (
              <p id="grievance-photo-error" className="auth-error" role="alert">
                {photoError}
              </p>
            )}

            {photoFile && photoPreviewUrl && (
              <div className="dash-photo-preview-card">
                <img
                  src={photoPreviewUrl}
                  alt={`Preview of selected photograph ${photoFile.name}`}
                  className="dash-photo-preview-img"
                />
                <div className="dash-photo-preview-info">
                  <p className="dash-photo-name">{photoFile.name}</p>
                  <p className="dash-photo-meta">
                    {formatFileSize(photoFile.size)} &middot; Local preview only
                  </p>
                  <div className="dash-photo-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-action dash-btn-sm"
                      onClick={handleReplacePhoto}
                    >
                      Replace Photo
                    </button>
                    <button
                      type="button"
                      className="dash-btn-danger-outline"
                      onClick={handleRemovePhoto}
                    >
                      Remove Photo
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {formErrorSummary && (
            <p className="dash-inline-submit-error" role="alert">
              {formErrorSummary}
            </p>
          )}

          <div className="dash-form-actions">
            <button type="submit" className="btn btn-primary btn-action">
              Validate &amp; Preview Submission
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-action"
              onClick={handleReset}
            >
              Clear Form
            </button>
          </div>
        </form>
      </div>
      )}
    </div>
  )
}

export default SubmitGrievanceSection
