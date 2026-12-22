import { useEffect, useRef, useState } from 'react'
import { GRIEVANCE_CATEGORIES } from '../../data/sampleGrievances.js'
import { useLanguage } from '../../i18n/LanguageContext.jsx'
import { classifyGrievanceSuggestions } from '../../utils/categorySuggester.js'
import { submitGrievanceRecord } from '../../utils/grievanceApi.js'
import {
  requestCurrentPosition,
  reverseGeocodeCoordinates,
} from '../../utils/geolocation.js'
import {
  formatFileSize,
  validateGrievanceForm,
  validatePhotoFile,
} from '../../utils/grievanceValidation.js'
import {
  appendTranscript,
  extractDeduplicatedTranscripts,
  getSpeechLocale,
  getSpeechRecognitionConstructor,
  mapSpeechErrorKey,
} from '../../utils/speechRecognition.js'

const TITLE_CLASSIFY_DEBOUNCE_MS = 300
const MIN_TITLE_FOR_AI = 4

const getInitialValues = () => ({
  title: '',
  description: '',
  category: '',
  state: '',
  district: '',
  city: '',
  address: '',
})

function mapGeoErrorKey(error) {
  if (!error) return 'dashboard.submit.detectUnknown'
  switch (error.code) {
    case 'UNSUPPORTED':
      return 'dashboard.submit.detectUnsupported'
    case 1:
      return 'dashboard.submit.detectPermissionDenied'
    case 2:
      return 'dashboard.submit.detectUnavailable'
    case 3:
      return 'dashboard.submit.detectTimeout'
    default:
      return 'dashboard.submit.detectUnknown'
  }
}

function SubmitGrievanceSection({ onGrievanceSubmitted, onViewStatus } = {}) {
  const { language, t, tCategory, languages } = useLanguage()
  const [values, setValues] = useState(getInitialValues)
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const [photoFile, setPhotoFile] = useState(null)
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState('')
  const [hasPhotoError, setHasPhotoError] = useState(false)
  const [hasFormError, setHasFormError] = useState(false)
  const [isPreviewOpen, setIsPreviewOpen] = useState(false)
  const [isConfirmed, setIsConfirmed] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submittedGrievance, setSubmittedGrievance] = useState(null)
  const [copiedId, setCopiedId] = useState(false)
  const [titleSuggestion, setTitleSuggestion] = useState({
    status: 'idle', // 'idle' | 'too_short' | 'loading' | 'suggested' | 'unclear'
    category: '',
    confidence: 0,
    suggestions: [],
    panelOpen: false,
  })
  const skipNextTitleSuggestRef = useRef(false)
  const suggestionSeqRef = useRef(0)
  const [locationState, setLocationState] = useState({
    status: 'idle', // 'idle' | 'loading' | 'success' | 'warning' | 'error'
    messageKey: '',
    messageParams: {},
    coords: null,
  })
  const [voiceState, setVoiceState] = useState({
    status: 'idle', // 'idle' | 'listening' | 'captured' | 'stopped' | 'cleared' | 'error' | 'unsupported'
    messageKey: '',
    errorDetail: '',
    interimTranscript: '',
    hasVoiceText: false,
  })

  const sectionTopRef = useRef(null)
  const fileInputRef = useRef(null)
  const geocodeAbortRef = useRef(null)
  const recognitionRef = useRef(null)
  const voiceBaseTextRef = useRef('')
  const voiceCapturedTextRef = useRef('')
  const voiceGotSpeechRef = useRef(false)
  const voiceErrorRef = useRef(false)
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
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop()
        } catch {
          // Ignore stop errors during unmount.
        }
        recognitionRef.current = null
      }
    }
  }, [])

  // Stop active voice session if the citizen switches language so the next
  // session picks up the updated recognition locale (en-IN / te-IN / hi-IN).
  useEffect(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch {
        // Ignore stop errors.
      }
      recognitionRef.current = null
      setVoiceState((prev) => ({
        ...prev,
        status: 'stopped',
        interimTranscript: '',
        messageKey: 'dashboard.submit.voice.stoppedNotice',
      }))
    }
  }, [language])

  // Debounced semantic category & clickable title suggestions
  useEffect(() => {
    if (skipNextTitleSuggestRef.current) {
      skipNextTitleSuggestRef.current = false
      return undefined
    }

    const trimmedTitle = values.title.trim()
    const trimmedDesc = values.description.trim()
    const requestId = ++suggestionSeqRef.current

    if (!trimmedTitle && !trimmedDesc) {
      setTitleSuggestion({
        status: 'idle',
        category: '',
        confidence: 0,
        suggestions: [],
        panelOpen: false,
      })
      setValues((prev) => (prev.category ? { ...prev, category: '' } : prev))
      return undefined
    }
    if (trimmedTitle.length < 3 && trimmedDesc.length < 10) {
      setTitleSuggestion({
        status: 'too_short',
        category: '',
        confidence: 0,
        suggestions: [],
        panelOpen: true,
      })
      setValues((prev) => (prev.category ? { ...prev, category: '' } : prev))
      return undefined
    }

    setTitleSuggestion((prev) => ({ ...prev, status: 'loading', panelOpen: true }))

    const timer = setTimeout(() => {
      if (!isMountedRef.current || requestId !== suggestionSeqRef.current) return
      const res = classifyGrievanceSuggestions(trimmedTitle, trimmedDesc)
      setTitleSuggestion({
        status: res.status,
        category: res.category,
        confidence: res.confidence,
        suggestions: res.suggestions || [],
        panelOpen: true,
      })
      if (res.status === 'suggested' && res.category) {
        setValues((prev) => ({ ...prev, category: res.category }))
        setErrors((prev) => ({ ...prev, category: '' }))
      } else {
        setValues((prev) => (prev.category ? { ...prev, category: '' } : prev))
      }
    }, TITLE_CLASSIFY_DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [values.title, values.description])

  const handleSelectTitleSuggestion = (suggestion) => {
    skipNextTitleSuggestRef.current = true
    setValues((prev) => ({
      ...prev,
      title: suggestion.title,
      category: suggestion.category,
    }))
    setTouched((prev) => ({ ...prev, title: true, category: true }))
    setErrors((prev) => ({ ...prev, title: '', category: '' }))
    setHasFormError(false)
    setIsConfirmed(false)
    setTitleSuggestion({
      status: 'suggested',
      category: suggestion.category,
      confidence: suggestion.confidence || 0.9,
      suggestions: [],
      panelOpen: false,
    })
  }

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreviewUrl('')
      return undefined
    }
    const objectUrl = URL.createObjectURL(photoFile)
    setPhotoPreviewUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [photoFile])

  // Dynamically translate active validation messages when language changes.
  const allCurrentErrors = validateGrievanceForm(values, t)
  const visibleErrors = {
    title: touched.title ? allCurrentErrors.title || '' : '',
    category: touched.category ? allCurrentErrors.category || '' : '',
    description: touched.description ? allCurrentErrors.description || '' : '',
    state: touched.state ? allCurrentErrors.state || '' : '',
    district: touched.district ? allCurrentErrors.district || '' : '',
    city: touched.city ? allCurrentErrors.city || '' : '',
    address: touched.address ? allCurrentErrors.address || '' : '',
  }

  const invalidFieldOrder = ['title', 'category', 'description', 'state', 'district', 'city', 'address']
  const currentInvalidFields = invalidFieldOrder.filter((field) => allCurrentErrors[field])
  const photoErrorMessage = hasPhotoError && errors.photoKey ? t(errors.photoKey) : ''

  const formErrorSummary = hasFormError
    ? currentInvalidFields.length > 0
      ? currentInvalidFields.length === 1
        ? t('validation.formSummarySingle')
        : t('validation.formSummaryMultiple', { count: currentInvalidFields.length })
      : hasPhotoError
        ? t('validation.photoSummaryError')
        : ''
    : ''

  const handleChange = (event) => {
    const { name, value } = event.target
    if (name === 'description' && recognitionRef.current) {
      // Stop active voice session if the user edits manually so a late speech
      // event cannot overwrite their manual edits.
      try {
        recognitionRef.current.stop()
      } catch {
        // Ignore stop errors.
      }
      recognitionRef.current = null
      setVoiceState((prev) => ({
        ...prev,
        status: voiceGotSpeechRef.current ? 'captured' : 'idle',
        interimTranscript: '',
        messageKey: voiceGotSpeechRef.current ? 'dashboard.submit.voice.capturedNotice' : '',
        errorDetail: '',
      }))
    }
    setValues((prev) => ({ ...prev, [name]: value }))
    setHasFormError(false)
    setIsConfirmed(false)
  }

  const handleBlur = (event) => {
    const { name } = event.target
    setTouched((prev) => ({ ...prev, [name]: true }))
  }

  const handlePhotoChange = (event) => {
    const file = event.target.files?.[0]
    setHasFormError(false)
    setIsConfirmed(false)
    if (!file) {
      return
    }

    const validationError = validatePhotoFile(file)
    if (validationError) {
      const errorKey = validationError.toLowerCase().includes('5 mb')
        ? 'validation.photoTooLarge'
        : 'validation.photoUnsupported'
      setHasPhotoError(true)
      setErrors((prev) => ({ ...prev, photoKey: errorKey }))
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
      return
    }

    setHasPhotoError(false)
    setErrors((prev) => ({ ...prev, photoKey: '' }))
    setPhotoFile(file)
  }

  const handleRemovePhoto = () => {
    setPhotoFile(null)
    setHasPhotoError(false)
    setErrors((prev) => ({ ...prev, photoKey: '' }))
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

  const handleStopVoice = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch {
        // Ignore stop errors.
      }
      recognitionRef.current = null
    }
    if (voiceErrorRef.current) {
      return
    }
    setVoiceState((prev) => ({
      ...prev,
      status: voiceGotSpeechRef.current ? 'captured' : 'error',
      interimTranscript: '',
      messageKey: voiceGotSpeechRef.current
        ? 'dashboard.submit.voice.capturedNotice'
        : 'dashboard.submit.voice.errorNoSpeech',
      errorDetail: '',
    }))
  }

  const handleStartVoice = () => {
    const RecognitionCtor = getSpeechRecognitionConstructor()
    if (!RecognitionCtor) {
      setVoiceState({
        status: 'unsupported',
        messageKey: 'dashboard.submit.voice.unsupported',
        errorDetail: 'SpeechRecognition API unavailable in this browser.',
        interimTranscript: '',
        hasVoiceText: voiceState.hasVoiceText,
      })
      return
    }

    if (recognitionRef.current) {
      handleStopVoice()
      return
    }

    const locale = getSpeechLocale(language)
    const priorDescription = values.description
    const priorCaptured = voiceCapturedTextRef.current
    voiceBaseTextRef.current = priorDescription
    voiceGotSpeechRef.current = false
    voiceErrorRef.current = false
    if (!voiceState.hasVoiceText) {
      voiceCapturedTextRef.current = ''
    }

    let recognition
    try {
      recognition = new RecognitionCtor()
    } catch (err) {
      setVoiceState({
        status: 'error',
        messageKey: 'dashboard.submit.voice.errorGeneric',
        errorDetail: err?.message || err?.name || '',
        interimTranscript: '',
        hasVoiceText: voiceState.hasVoiceText,
      })
      return
    }

    recognition.lang = locale
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 1

    recognition.onresult = (event) => {
      if (!isMountedRef.current) return

      const { finalTranscript, interimTranscript } = extractDeduplicatedTranscripts(
        event.results
      )

      if (finalTranscript || interimTranscript) {
        voiceGotSpeechRef.current = true
      }

      if (finalTranscript) {
        voiceCapturedTextRef.current = appendTranscript(priorCaptured, finalTranscript)
        setValues((prev) => {
          const nextDescription = appendTranscript(priorDescription, finalTranscript)
          return prev.description === nextDescription
            ? prev
            : { ...prev, description: nextDescription }
        })
        setHasFormError(false)
        setIsConfirmed(false)
        setVoiceState((prev) => ({
          ...prev,
          status: 'listening',
          interimTranscript,
          hasVoiceText: true,
          errorDetail: '',
        }))
      } else {
        setVoiceState((prev) => ({
          ...prev,
          status: 'listening',
          interimTranscript,
          errorDetail: '',
        }))
      }
    }

    recognition.onerror = (event) => {
      if (!isMountedRef.current) return
      const errCode = event?.error || 'unknown'
      const errMessage = event?.message ? `: ${event.message}` : ''
      const errKey = mapSpeechErrorKey(errCode)
      recognitionRef.current = null
      voiceErrorRef.current = true
      if (!errKey) {
        setVoiceState((prev) => ({
          ...prev,
          status: 'idle',
          interimTranscript: '',
          messageKey: '',
          errorDetail: '',
        }))
        return
      }
      setVoiceState((prev) => ({
        ...prev,
        status: 'error',
        messageKey: errKey,
        errorDetail: `${errCode}${errMessage}`,
        interimTranscript: '',
      }))
    }

    recognition.onend = () => {
      if (!isMountedRef.current) return
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null
        if (voiceErrorRef.current) return
        setVoiceState((prev) =>
          prev.status === 'listening'
            ? {
                ...prev,
                status: voiceGotSpeechRef.current ? 'captured' : 'error',
                interimTranscript: '',
                messageKey: voiceGotSpeechRef.current
                  ? 'dashboard.submit.voice.capturedNotice'
                  : 'dashboard.submit.voice.errorNoSpeech',
                errorDetail: voiceGotSpeechRef.current ? '' : 'no-speech',
              }
            : prev
        )
      }
    }

    try {
      recognitionRef.current = recognition
      recognition.start()
      setVoiceState((prev) => ({
        ...prev,
        status: 'listening',
        messageKey: '',
        errorDetail: '',
        interimTranscript: '',
      }))
    } catch (err) {
      recognitionRef.current = null
      voiceErrorRef.current = true
      setVoiceState((prev) => ({
        ...prev,
        status: 'error',
        messageKey: 'dashboard.submit.voice.errorGeneric',
        errorDetail: err?.message || err?.name || 'start-failed',
        interimTranscript: '',
      }))
    }
  }

  const handleClearVoiceInput = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch {
        // Ignore stop errors.
      }
      recognitionRef.current = null
    }

    const captured = voiceCapturedTextRef.current.trim()
    setValues((prev) => {
      if (!captured) return prev
      if (prev.description.endsWith(captured)) {
        const remaining = prev.description.slice(0, prev.description.length - captured.length).trimEnd()
        return { ...prev, description: remaining }
      }
      if (prev.description.includes(captured)) {
        return {
          ...prev,
          description: prev.description.replace(captured, '').replace(/\s{2,}/g, ' ').trim(),
        }
      }
      return { ...prev, description: voiceBaseTextRef.current }
    })

    voiceCapturedTextRef.current = ''
    setHasFormError(false)
    setIsConfirmed(false)
    setVoiceState({
      status: 'cleared',
      messageKey: 'dashboard.submit.voice.clearedNotice',
      interimTranscript: '',
      hasVoiceText: false,
    })
  }

  const handleReset = () => {
    geocodeAbortRef.current?.abort()
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch {
        // Ignore stop errors.
      }
      recognitionRef.current = null
    }
    voiceBaseTextRef.current = ''
    voiceCapturedTextRef.current = ''
    voiceGotSpeechRef.current = false
    voiceErrorRef.current = false
    setValues(getInitialValues())
    setErrors({})
    setTouched({})
    setHasFormError(false)
    setIsPreviewOpen(false)
    setIsConfirmed(false)
    setSubmitError('')
    setSubmittedGrievance(null)
    setCopiedId(false)
    setTitleSuggestion({ status: 'idle', category: '' })
    setVoiceState({
      status: 'idle',
      messageKey: '',
      errorDetail: '',
      interimTranscript: '',
      hasVoiceText: false,
    })
    setLocationState({ status: 'idle', messageKey: '', messageParams: {}, coords: null })
    handleRemovePhoto()
  }

  const handleDetectLocation = async () => {
    geocodeAbortRef.current?.abort()
    const controller = new AbortController()
    geocodeAbortRef.current = controller

    setHasFormError(false)
    setIsConfirmed(false)
    setLocationState({
      status: 'loading',
      messageKey: 'dashboard.submit.detectRequesting',
      messageParams: {},
      coords: null,
    })

    let position
    try {
      position = await requestCurrentPosition()
    } catch (geoError) {
      if (!isMountedRef.current) return
      setLocationState({
        status: 'error',
        messageKey: mapGeoErrorKey(geoError),
        messageParams: {},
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
      messageKey: 'dashboard.submit.detectLookingUp',
      messageParams: {},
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

      if (!hasAnyField) {
        setLocationState({
          status: 'warning',
          messageKey: 'dashboard.submit.detectMissingAddress',
          messageParams: {},
          coords,
        })
        return
      }

      const missingLabelKeys = [
        !detected.state && 'dashboard.submit.stateLabel',
        !detected.district && 'dashboard.submit.districtLabel',
        !detected.city && 'dashboard.submit.cityLabel',
        !detected.address && 'dashboard.submit.addressLabel',
      ].filter(Boolean)

      if (missingLabelKeys.length > 0) {
        setLocationState({
          status: 'warning',
          messageKey: 'dashboard.submit.detectPartial',
          messageParams: { missingKeys: missingLabelKeys },
          coords,
        })
      } else {
        setLocationState({
          status: 'success',
          messageKey: 'dashboard.submit.detectSuccess',
          messageParams: {},
          coords,
        })
      }
    } catch (err) {
      if (err?.name === 'AbortError' || !isMountedRef.current) return
      setLocationState({
        status: 'warning',
        messageKey: 'dashboard.submit.detectLookupFailed',
        messageParams: {},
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
    const validationErrors = validateGrievanceForm(values, t)
    setTouched({
      title: true,
      description: true,
      category: true,
      state: true,
      district: true,
      city: true,
      address: true,
    })
    setIsConfirmed(false)

    const invalidFields = invalidFieldOrder.filter((field) => validationErrors[field])
    if (invalidFields.length > 0) {
      setIsPreviewOpen(false)
      setHasFormError(true)
      const firstInvalidField =
        invalidFields[0] === 'category' ? 'title' : invalidFields[0]
      focusAndScrollTo(fieldRefs[firstInvalidField].current)
      return
    }

    if (hasPhotoError) {
      setIsPreviewOpen(false)
      setHasFormError(true)
      focusAndScrollTo(fileInputRef.current)
      return
    }

    setHasFormError(false)
    setIsPreviewOpen(true)
    sectionTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const handleEditPreview = () => {
    if (isSubmitting) return
    setIsPreviewOpen(false)
    setIsConfirmed(false)
    setSubmitError('')
    sectionTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const handleConfirmPreview = async () => {
    if (isSubmitting || submittedGrievance) return

    const validationErrors = validateGrievanceForm(values, t)
    const invalidFields = invalidFieldOrder.filter((field) => validationErrors[field])
    if (invalidFields.length > 0 || hasPhotoError) {
      setIsPreviewOpen(false)
      setHasFormError(true)
      return
    }

    setIsSubmitting(true)
    setSubmitError('')

    const result = await submitGrievanceRecord({
      title: values.title,
      description: values.description,
      category: values.category,
      state: values.state,
      district: values.district,
      city: values.city,
      address: values.address,
      latitude: locationState.coords?.latitude ?? null,
      longitude: locationState.coords?.longitude ?? null,
    })

    if (!isMountedRef.current) return
    setIsSubmitting(false)

    if (!result.ok || !result.grievance) {
      setSubmitError(result.message || 'Failed to register grievance. Please try again.')
      return
    }

    setSubmittedGrievance(result.grievance)
    setIsConfirmed(true)
    onGrievanceSubmitted?.(result.grievance)
    sectionTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const handleCopyTrackingId = async () => {
    if (!submittedGrievance?.id) return
    try {
      await navigator.clipboard.writeText(submittedGrievance.id)
      setCopiedId(true)
      setTimeout(() => {
        if (isMountedRef.current) setCopiedId(false)
      }, 2000)
    } catch {
      setCopiedId(false)
    }
  }

  const renderedLocationMessage = locationState.messageKey
    ? locationState.messageParams.missingKeys
      ? t(locationState.messageKey, {
          fields: locationState.messageParams.missingKeys.map((k) => t(k)).join(', '),
        })
      : t(locationState.messageKey)
    : ''

  return (
    <div ref={sectionTopRef} className="dash-section">
      <div className="dash-section-header">
        <span className="dash-sample-pill">{t('common.prototypeOnly')}</span>
        <h1 className="dash-page-title">
          {isPreviewOpen ? t('dashboard.submit.previewTitle') : t('dashboard.submit.title')}
        </h1>
        <p className="dash-page-subtitle">
          {isPreviewOpen
            ? t('dashboard.submit.previewSubtitle')
            : t('dashboard.submit.subtitle')}
        </p>
      </div>

      {isPreviewOpen ? (
        <div
          className="dash-panel dash-preview-panel"
          role="region"
          aria-label={t('dashboard.submit.previewTitle')}
        >
          <div className="dash-preview-header">
            <span className="dash-sample-pill">{t('dashboard.submit.previewBadge')}</span>
            <h2 className="dash-preview-title">{values.title.trim()}</h2>
            <p className="dash-track-meta">
              {t('dashboard.table.category')}: {tCategory(values.category)}
            </p>
          </div>

          {isConfirmed && (
            <div className="dash-notice dash-notice-confirm" role="status">
              <strong>{t('dashboard.submit.previewConfirmedPrefix')}</strong>{' '}
              {t('dashboard.submit.previewConfirmedBody')}
            </div>
          )}

          <div className="dash-modal-block">
            <h3 className="dash-subheading">{t('dashboard.submit.descriptionLabel')}</h3>
            <p className="dash-detail-copy">{values.description.trim()}</p>
          </div>

          <div className="dash-modal-block">
            <h3 className="dash-subheading">{t('dashboard.submit.locationLegend')}</h3>
            <dl className="dash-detail-grid">
              <div className="dash-detail-item">
                <dt>{t('dashboard.submit.stateLabel')}</dt>
                <dd>{values.state.trim()}</dd>
              </div>
              <div className="dash-detail-item">
                <dt>{t('dashboard.submit.districtLabel')}</dt>
                <dd>{values.district.trim()}</dd>
              </div>
              <div className="dash-detail-item">
                <dt>{t('dashboard.submit.cityLabel')}</dt>
                <dd>{values.city.trim()}</dd>
              </div>
              <div className="dash-detail-item">
                <dt>{t('dashboard.submit.addressLabel')}</dt>
                <dd>{values.address.trim()}</dd>
              </div>
            </dl>
            {locationState.coords && (
              <p className="dash-hint">
                {t('dashboard.submit.coordsLabel')}: {locationState.coords.latitude},{' '}
                {locationState.coords.longitude}
                {locationState.coords.accuracy !== null &&
                  ` (${t('dashboard.submit.accuracyLabel', { meters: locationState.coords.accuracy })})`}
              </p>
            )}
          </div>

          <div className="dash-modal-block">
            <h3 className="dash-subheading">{t('dashboard.submit.uploadedPhoto')}</h3>
            {photoFile && photoPreviewUrl ? (
              <div className="dash-photo-preview-card">
                <img
                  src={photoPreviewUrl}
                  alt={photoFile.name}
                  className="dash-photo-preview-img"
                />
                <div className="dash-photo-preview-info">
                  <p className="dash-photo-name">{photoFile.name}</p>
                  <p className="dash-photo-meta">
                    {formatFileSize(photoFile.size)} &middot; {t('dashboard.submit.photoNotUploaded')}
                  </p>
                </div>
              </div>
            ) : (
              <p className="dash-hint">{t('dashboard.submit.noPhoto')}</p>
            )}
          </div>

          {submitError && (
            <div className="dash-error-banner" role="alert">
              {submitError}
            </div>
          )}

          {submittedGrievance ? (
            <div className="dash-success-card" role="status">
              <div className="dash-notice dash-notice-confirm">
                <strong>Your grievance has been registered successfully.</strong>
              </div>
              <dl className="dash-detail-grid">
                <div className="dash-detail-item">
                  <dt>Grievance Tracking ID</dt>
                  <dd className="dash-id-cell">{submittedGrievance.id}</dd>
                </div>
                <div className="dash-detail-item">
                  <dt>Grievance Title</dt>
                  <dd>{submittedGrievance.title}</dd>
                </div>
                <div className="dash-detail-item">
                  <dt>Submission Date</dt>
                  <dd>{submittedGrievance.submittedDate}</dd>
                </div>
                <div className="dash-detail-item">
                  <dt>Current Status</dt>
                  <dd>{submittedGrievance.status || 'Submitted'}</dd>
                </div>
              </dl>
              <div className="dash-form-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-action"
                  onClick={handleCopyTrackingId}
                >
                  {copiedId ? 'Copied!' : 'Copy Tracking ID'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-action"
                  onClick={() => onViewStatus?.(submittedGrievance.id)}
                >
                  View Grievance Status
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-action"
                  onClick={handleReset}
                >
                  Submit Another Grievance
                </button>
              </div>
            </div>
          ) : (
            <div className="dash-form-actions">
              <button
                type="button"
                className="btn btn-primary btn-action"
                disabled={isSubmitting}
                onClick={handleConfirmPreview}
              >
                {isSubmitting ? 'Submitting...' : t('common.confirm')}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-action"
                disabled={isSubmitting}
                onClick={handleEditPreview}
              >
                {t('common.edit')}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-action"
                disabled={isSubmitting}
                onClick={handleReset}
              >
                {t('common.clearForm')}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="dash-panel">
          {formErrorSummary && (
            <div className="dash-notice dash-notice-error" role="alert">
              {formErrorSummary}
            </div>
          )}

          <form className="dash-form" onSubmit={handleSubmit} noValidate>
            <div className="auth-field">
              <label className="auth-label" htmlFor="grievance-title">
                {t('dashboard.submit.titleLabel')}
                <span className="auth-required" aria-hidden="true">*</span>
              </label>
              <input
                ref={fieldRefs.title}
                id="grievance-title"
                name="title"
                type="text"
                className={`auth-input${visibleErrors.title ? ' auth-input-invalid' : ''}`}
                value={values.title}
                onChange={handleChange}
                onBlur={handleBlur}
                placeholder={t('dashboard.submit.titlePlaceholder')}
                aria-invalid={visibleErrors.title ? 'true' : 'false'}
                aria-describedby={visibleErrors.title ? 'grievance-title-error' : undefined}
              />
              {visibleErrors.title && (
                <p id="grievance-title-error" className="auth-error" role="alert">
                  {visibleErrors.title}
                </p>
              )}
              {titleSuggestion.status !== 'idle' && (
                <div className="dash-title-suggestion" aria-live="polite">
                  {titleSuggestion.status === 'loading' && (
                    <span className="dash-ai-loading-row dash-ai-meta">
                      <span className="dash-spinner-dark" aria-hidden="true" />
                      Analyzing title to identify category...
                    </span>
                  )}
                  {(titleSuggestion.status === 'too_short' ||
                    titleSuggestion.status === 'unclear') && (
                    <span className="dash-ai-meta">
                      Enter more details to identify the grievance category.
                    </span>
                  )}
                  {titleSuggestion.status === 'suggested' && titleSuggestion.category && (
                    <>
                      <div className="dash-title-suggestion-row">
                        <span className="dash-ai-inline-badge">AI Suggested Category</span>
                        <strong>{tCategory(titleSuggestion.category)}</strong>
                      </div>
                      {titleSuggestion.panelOpen && titleSuggestion.suggestions.length > 0 && (
                        <ul
                          className="dash-title-autocomplete"
                          role="listbox"
                          aria-label="Suggested grievance titles"
                        >
                          {titleSuggestion.suggestions.map((item) => (
                            <li key={`${item.category}-${item.title}`}>
                              <button
                                type="button"
                                className="dash-title-autocomplete-btn"
                                onClick={() => handleSelectTitleSuggestion(item)}
                              >
                                <span className="dash-title-autocomplete-text">{item.title}</span>
                                <span className="dash-ai-inline-badge">
                                  {tCategory(item.category)}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </div>
              )}
              {visibleErrors.category && (
                <p id="grievance-category-error" className="auth-error" role="alert">
                  Enter more details in the Grievance Title so a category can be identified.
                </p>
              )}
            </div>

            <div className="auth-field">
              <label className="auth-label" htmlFor="grievance-description">
                {t('dashboard.submit.descriptionLabel')}
                <span className="auth-required" aria-hidden="true">*</span>
              </label>
              <textarea
                ref={fieldRefs.description}
                id="grievance-description"
                name="description"
                rows="4"
                className={`auth-input dash-textarea${visibleErrors.description ? ' auth-input-invalid' : ''}${voiceState.status === 'listening' ? ' dash-textarea-listening' : ''}`}
                value={
                  voiceState.status === 'listening' && voiceState.interimTranscript
                    ? appendTranscript(values.description, voiceState.interimTranscript)
                    : values.description
                }
                onChange={handleChange}
                onBlur={handleBlur}
                placeholder={t('dashboard.submit.descriptionPlaceholder')}
                aria-invalid={visibleErrors.description ? 'true' : 'false'}
                aria-describedby={visibleErrors.description ? 'grievance-description-error' : undefined}
              />
              {visibleErrors.description && (
                <p id="grievance-description-error" className="auth-error" role="alert">
                  {visibleErrors.description}
                </p>
              )}

              <div className="dash-voice-box">
                <div className="dash-voice-top">
                  <p className="dash-voice-instruction">
                    {t('dashboard.submit.voice.instruction')}
                  </p>
                  <div className="dash-voice-controls">
                    {voiceState.status === 'listening' ? (
                      <button
                        type="button"
                        className="dash-voice-btn dash-voice-btn-stop"
                        onClick={handleStopVoice}
                      >
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          aria-hidden="true"
                        >
                          <rect x="6" y="6" width="12" height="12" rx="2" />
                        </svg>
                        <span>{t('dashboard.submit.voice.stopBtn')}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="dash-voice-btn"
                        onClick={handleStartVoice}
                      >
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
                          <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
                          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                          <line x1="12" y1="19" x2="12" y2="22" />
                        </svg>
                        <span>{t('dashboard.submit.voice.speakBtn')}</span>
                      </button>
                    )}

                    {voiceState.hasVoiceText && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-action dash-btn-sm"
                        onClick={handleClearVoiceInput}
                      >
                        {t('dashboard.submit.voice.clearBtn')}
                      </button>
                    )}
                  </div>
                </div>

                {voiceState.status === 'listening' && (
                  <div className="dash-voice-status dash-voice-listening" role="status">
                    <div className="dash-voice-indicator-row">
                      <span className="dash-voice-pulse" aria-hidden="true" />
                      <span>
                        {t('dashboard.submit.voice.listening', {
                          language:
                            languages.find((l) => l.code === language)?.nativeLabel || 'English',
                          locale: getSpeechLocale(language),
                        })}
                      </span>
                    </div>
                    {voiceState.interimTranscript && (
                      <p className="dash-voice-interim">
                        <strong>{t('dashboard.submit.voice.interimLabel')}</strong>{' '}
                        {voiceState.interimTranscript}
                      </p>
                    )}
                  </div>
                )}

                {voiceState.status !== 'listening' && voiceState.messageKey && (
                  <div
                    className={`dash-voice-status dash-voice-${voiceState.status}`}
                    role={
                      voiceState.status === 'error' || voiceState.status === 'unsupported'
                        ? 'alert'
                        : 'status'
                    }
                  >
                    <p>{t(voiceState.messageKey)}</p>
                    {voiceState.errorDetail && (
                      <p className="dash-voice-detail">
                        {t('dashboard.submit.voice.errorDetailLabel')} {voiceState.errorDetail}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            <fieldset className="dash-fieldset">
              <legend className="dash-legend">{t('dashboard.submit.locationLegend')}</legend>

              <div className="dash-detect-row">
                <div className="dash-detect-copy">
                  <p className="dash-detect-title">{t('dashboard.submit.detectTitle')}</p>
                  <p className="dash-detect-hint">{t('dashboard.submit.detectHint')}</p>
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
                      <span>{t('dashboard.submit.detectingBtn')}</span>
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
                      <span>{t('dashboard.submit.detectBtn')}</span>
                    </>
                  )}
                </button>
              </div>

              {locationState.status !== 'idle' && (
                <div
                  className={`dash-location-status dash-location-${locationState.status}`}
                  role={locationState.status === 'error' ? 'alert' : 'status'}
                >
                  <p>{renderedLocationMessage}</p>
                  {locationState.coords && (
                    <p className="dash-location-coords">
                      {t('dashboard.submit.coordsLabel')}: {locationState.coords.latitude},{' '}
                      {locationState.coords.longitude}
                      {locationState.coords.accuracy !== null &&
                        ` (${t('dashboard.submit.accuracyLabel', { meters: locationState.coords.accuracy })})`}
                    </p>
                  )}
                </div>
              )}

              <div className="dash-form-grid-3">
                <div className="auth-field">
                  <label className="auth-label" htmlFor="grievance-state">
                    {t('dashboard.submit.stateLabel')}
                    <span className="auth-required" aria-hidden="true">*</span>
                  </label>
                  <input
                    ref={fieldRefs.state}
                    id="grievance-state"
                    name="state"
                    type="text"
                    className={`auth-input${visibleErrors.state ? ' auth-input-invalid' : ''}`}
                    value={values.state}
                    onChange={handleChange}
                    onBlur={handleBlur}
                    placeholder={t('dashboard.submit.statePlaceholder')}
                    aria-invalid={visibleErrors.state ? 'true' : 'false'}
                    aria-describedby={visibleErrors.state ? 'grievance-state-error' : undefined}
                  />
                  {visibleErrors.state && (
                    <p id="grievance-state-error" className="auth-error" role="alert">
                      {visibleErrors.state}
                    </p>
                  )}
                </div>

                <div className="auth-field">
                  <label className="auth-label" htmlFor="grievance-district">
                    {t('dashboard.submit.districtLabel')}
                    <span className="auth-required" aria-hidden="true">*</span>
                  </label>
                  <input
                    ref={fieldRefs.district}
                    id="grievance-district"
                    name="district"
                    type="text"
                    className={`auth-input${visibleErrors.district ? ' auth-input-invalid' : ''}`}
                    value={values.district}
                    onChange={handleChange}
                    onBlur={handleBlur}
                    placeholder={t('dashboard.submit.districtPlaceholder')}
                    aria-invalid={visibleErrors.district ? 'true' : 'false'}
                    aria-describedby={visibleErrors.district ? 'grievance-district-error' : undefined}
                  />
                  {visibleErrors.district && (
                    <p id="grievance-district-error" className="auth-error" role="alert">
                      {visibleErrors.district}
                    </p>
                  )}
                </div>

                <div className="auth-field">
                  <label className="auth-label" htmlFor="grievance-city">
                    {t('dashboard.submit.cityLabel')}
                    <span className="auth-required" aria-hidden="true">*</span>
                  </label>
                  <input
                    ref={fieldRefs.city}
                    id="grievance-city"
                    name="city"
                    type="text"
                    className={`auth-input${visibleErrors.city ? ' auth-input-invalid' : ''}`}
                    value={values.city}
                    onChange={handleChange}
                    onBlur={handleBlur}
                    placeholder={t('dashboard.submit.cityPlaceholder')}
                    aria-invalid={visibleErrors.city ? 'true' : 'false'}
                    aria-describedby={visibleErrors.city ? 'grievance-city-error' : undefined}
                  />
                  {visibleErrors.city && (
                    <p id="grievance-city-error" className="auth-error" role="alert">
                      {visibleErrors.city}
                    </p>
                  )}
                </div>
              </div>

              <div className="auth-field">
                <label className="auth-label" htmlFor="grievance-address">
                  {t('dashboard.submit.addressLabel')}
                  <span className="auth-required" aria-hidden="true">*</span>
                </label>
                <input
                  ref={fieldRefs.address}
                  id="grievance-address"
                  name="address"
                  type="text"
                  className={`auth-input${visibleErrors.address ? ' auth-input-invalid' : ''}`}
                  value={values.address}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  placeholder={t('dashboard.submit.addressPlaceholder')}
                  aria-invalid={visibleErrors.address ? 'true' : 'false'}
                  aria-describedby={visibleErrors.address ? 'grievance-address-error' : undefined}
                />
                {visibleErrors.address && (
                  <p id="grievance-address-error" className="auth-error" role="alert">
                    {visibleErrors.address}
                  </p>
                )}
              </div>
            </fieldset>

            <div className="auth-field">
              <label className="auth-label" htmlFor="grievance-photo">
                {t('dashboard.submit.photoLabel')}{' '}
                <span className="dash-optional-tag">{t('common.optional')}</span>
              </label>
              <input
                ref={fileInputRef}
                id="grievance-photo"
                name="photo"
                type="file"
                accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                className="dash-file-input"
                onChange={handlePhotoChange}
                aria-invalid={photoErrorMessage ? 'true' : 'false'}
                aria-describedby={photoErrorMessage ? 'grievance-photo-error' : 'grievance-photo-hint'}
              />
              <p id="grievance-photo-hint" className="auth-hint">
                {t('dashboard.submit.photoHint')}
              </p>
              {photoErrorMessage && (
                <p id="grievance-photo-error" className="auth-error" role="alert">
                  {photoErrorMessage}
                </p>
              )}

              {photoFile && photoPreviewUrl && (
                <div className="dash-photo-preview-card">
                  <img
                    src={photoPreviewUrl}
                    alt={photoFile.name}
                    className="dash-photo-preview-img"
                  />
                  <div className="dash-photo-preview-info">
                    <p className="dash-photo-name">{photoFile.name}</p>
                    <p className="dash-photo-meta">
                      {formatFileSize(photoFile.size)} &middot; {t('dashboard.submit.photoLocalOnly')}
                    </p>
                    <div className="dash-photo-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-action dash-btn-sm"
                        onClick={handleReplacePhoto}
                      >
                        {t('dashboard.submit.replacePhoto')}
                      </button>
                      <button
                        type="button"
                        className="dash-btn-danger-outline"
                        onClick={handleRemovePhoto}
                      >
                        {t('dashboard.submit.removePhoto')}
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
                {t('dashboard.submit.validatePreviewBtn')}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-action"
                onClick={handleReset}
              >
                {t('common.clearForm')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

export default SubmitGrievanceSection
