import { useEffect, useRef, useState } from 'react'
import {
  AI_CATEGORY_TO_SECTOR,
  GRIEVANCE_CATEGORIES,
  SAMPLE_GRIEVANCES,
} from '../../data/sampleGrievances.js'
import { useLanguage } from '../../i18n/LanguageContext.jsx'
import {
  analyzeGrievanceText,
  computeFileSha256,
  followExistingGrievance,
} from '../../utils/aiApi.js'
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

const AI_DEBOUNCE_MS = 650
const MIN_TITLE_FOR_AI = 4
const MIN_DESCRIPTION_FOR_AI = 10
const LOW_CONFIDENCE_THRESHOLD = 0.55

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

function SubmitGrievanceSection({ sessionToken = null, onViewExistingGrievance = null }) {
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
  const [categoryManuallySet, setCategoryManuallySet] = useState(false)
  const [aiState, setAiState] = useState({
    status: 'idle', // 'idle' | 'loading' | 'suggested' | 'low_confidence' | 'ambiguous' | 'insufficient_evidence' | 'needs_translation' | 'error'
    suggestedSector: '',
    candidateSectors: [],
    recommendedDepartment: '',
    alternativeDepartments: [],
    confidence: null,
    confidenceType: '',
    detectedLanguage: '',
    explanation: '',
  })
  const [verificationState, setVerificationState] = useState({
    duplicate: null,
    screening: null,
  })
  const [continueAsSeparate, setContinueAsSeparate] = useState(false)
  const [activeFollowId, setActiveFollowId] = useState('')
  const [followNote, setFollowNote] = useState('')
  const [followFeedback, setFollowFeedback] = useState({ type: '', message: '' })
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
  const aiAbortRef = useRef(null)
  const recognitionRef = useRef(null)
  const voiceBaseTextRef = useRef('')
  const voiceCapturedTextRef = useRef('')
  const voiceGotSpeechRef = useRef(false)
  const voiceErrorRef = useRef(false)
  const manualCategoryTextRef = useRef('')
  const lastAnalyzedTextRef = useRef('')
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
      aiAbortRef.current?.abort()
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

  const runAiAnalysis = async (titleText, descriptionText, { force = false } = {}) => {
    const trimmedTitle = titleText.trim()
    const trimmedDescription = descriptionText.trim()

    // Require either a meaningful title or description; when both exist, send
    // both together so description context always refines the classification.
    if (
      trimmedTitle.length < MIN_TITLE_FOR_AI &&
      trimmedDescription.length < MIN_DESCRIPTION_FOR_AI
    ) {
      return
    }

    const combinedKey = `${trimmedTitle}\n${trimmedDescription}`
    if (!force && combinedKey === lastAnalyzedTextRef.current) {
      return
    }

    aiAbortRef.current?.abort()
    const controller = new AbortController()
    aiAbortRef.current = controller
    lastAnalyzedTextRef.current = combinedKey

    setAiState((prev) => ({
      ...prev,
      status: 'loading',
    }))

    let imageMetadata = null
    if (photoFile) {
      const sha256Hash = await computeFileSha256(photoFile)
      imageMetadata = {
        filename: photoFile.name,
        mime_type: photoFile.type,
        size_bytes: photoFile.size,
        ...(sha256Hash ? { sha256_hash: sha256Hash } : {}),
      }
    }

    const previewExistingComplaints = sessionToken
      ? undefined
      : SAMPLE_GRIEVANCES.map((item) => ({
          id: item.id,
          title: item.title,
          description: item.description,
          category: item.category,
          status: item.status,
          submitted_at: item.submittedDate,
        }))

    const result = await analyzeGrievanceText(
      {
        title: trimmedTitle,
        description: trimmedDescription,
        claimedCategory: values.category || undefined,
        latitude: locationState.coords?.latitude,
        longitude: locationState.coords?.longitude,
        city: values.city || undefined,
        imageMetadata,
        existingComplaints: previewExistingComplaints,
        sessionToken,
      },
      { signal: controller.signal }
    )

    if (result.aborted || !isMountedRef.current) return

    const keepManualForCurrentText =
      categoryManuallySet && manualCategoryTextRef.current === combinedKey

    if (!result.ok) {
      setVerificationState({ duplicate: null, screening: null })
      if (!keepManualForCurrentText) {
        setValues((prev) => ({ ...prev, category: '' }))
        setCategoryManuallySet(false)
        manualCategoryTextRef.current = ''
      }
      const errorLabel = result.code
        ? `[${result.code}${result.status ? ` / HTTP ${result.status}` : ''}] ${result.message || ''}`
        : result.message || ''
      setAiState({
        status: 'error',
        suggestedSector: '',
        candidateSectors: [],
        recommendedDepartment: '',
        alternativeDepartments: [],
        confidence: null,
        confidenceType: '',
        detectedLanguage: '',
        explanation: errorLabel.trim(),
      })
      return
    }

    const data = result.data || {}
    setVerificationState({
      duplicate: data.duplicate || null,
      screening: data.suspicious_screening || null,
    })
    setContinueAsSeparate(false)
    setFollowFeedback({ type: '', message: '' })
    const confidence = typeof data.confidence === 'number' ? data.confidence : null
    const confidenceType = data.confidence_type || ''
    const recommendedDepartment = data.recommended_department || ''
    const alternativeDepartments = Array.isArray(data.alternative_departments)
      ? data.alternative_departments
      : []

    if (data.language?.requires_translation) {
      if (!keepManualForCurrentText) {
        setValues((prev) => ({ ...prev, category: '' }))
        setCategoryManuallySet(false)
        manualCategoryTextRef.current = ''
      }
      setAiState({
        status: 'needs_translation',
        suggestedSector: '',
        candidateSectors: [],
        recommendedDepartment: '',
        alternativeDepartments: [],
        confidence: null,
        confidenceType: '',
        detectedLanguage: data.language.detected_language || data.language.language_code || '',
        explanation: data.language.explanation || '',
      })
      return
    }

    if (data.category_status === 'ambiguous') {
      if (!keepManualForCurrentText) {
        setValues((prev) => ({ ...prev, category: '' }))
        setCategoryManuallySet(false)
        manualCategoryTextRef.current = ''
      }
      const mappedCandidates = Array.isArray(data.candidate_categories)
        ? [...new Set(data.candidate_categories.map((cat) => AI_CATEGORY_TO_SECTOR[cat]).filter(Boolean))]
        : []
      setAiState({
        status: 'ambiguous',
        suggestedSector: '',
        candidateSectors: mappedCandidates,
        recommendedDepartment: '',
        alternativeDepartments,
        confidence,
        confidenceType,
        detectedLanguage: data.language?.detected_language || '',
        explanation: data.explanation?.category_explanation || '',
      })
      return
    }

    const mappedSector = data.category ? AI_CATEGORY_TO_SECTOR[data.category] || '' : ''

    if (data.category_status !== 'classified' || !mappedSector) {
      if (!keepManualForCurrentText) {
        setValues((prev) => ({ ...prev, category: '' }))
        setCategoryManuallySet(false)
        manualCategoryTextRef.current = ''
      }
      setAiState({
        status: 'insufficient_evidence',
        suggestedSector: '',
        candidateSectors: [],
        recommendedDepartment: '',
        alternativeDepartments: [],
        confidence,
        confidenceType,
        detectedLanguage: data.language?.detected_language || '',
        explanation: data.explanation?.category_explanation || '',
      })
      return
    }

    const isLowConfidence = confidence === null || confidence < LOW_CONFIDENCE_THRESHOLD

    if (isLowConfidence) {
      if (!keepManualForCurrentText) {
        setValues((prev) => ({ ...prev, category: '' }))
        setCategoryManuallySet(false)
        manualCategoryTextRef.current = ''
      }
      setAiState({
        status: 'low_confidence',
        suggestedSector: mappedSector,
        candidateSectors: [mappedSector],
        recommendedDepartment,
        alternativeDepartments,
        confidence,
        confidenceType,
        detectedLanguage: data.language?.detected_language || '',
        explanation: data.explanation?.category_explanation || '',
      })
      return
    }

    if (!keepManualForCurrentText) {
      setValues((prev) => ({ ...prev, category: mappedSector }))
      setCategoryManuallySet(false)
      manualCategoryTextRef.current = ''
    }

    setAiState({
      status: 'suggested',
      suggestedSector: mappedSector,
      candidateSectors: [mappedSector],
      recommendedDepartment,
      alternativeDepartments,
      confidence,
      confidenceType,
      detectedLanguage: data.language?.detected_language || '',
      explanation: data.explanation?.category_explanation || '',
    })
  }

  // Debounced auto-classification when title or description changes.
  useEffect(() => {
    if (isPreviewOpen) return undefined
    const trimmedTitle = values.title.trim()
    const trimmedDescription = values.description.trim()

    if (
      trimmedTitle.length < MIN_TITLE_FOR_AI &&
      trimmedDescription.length < MIN_DESCRIPTION_FOR_AI
    ) {
      aiAbortRef.current?.abort()
      lastAnalyzedTextRef.current = ''
      if (!categoryManuallySet) {
        setValues((prev) => (prev.category ? { ...prev, category: '' } : prev))
      }
      setAiState((prev) =>
        prev.status === 'idle'
          ? prev
          : {
              status: 'idle',
              suggestedSector: '',
              candidateSectors: [],
              recommendedDepartment: '',
              alternativeDepartments: [],
              confidence: null,
              confidenceType: '',
              detectedLanguage: '',
              explanation: '',
            }
      )
      return undefined
    }

    const timer = setTimeout(() => {
      runAiAnalysis(values.title, values.description)
    }, AI_DEBOUNCE_MS)

    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values.title, values.description, isPreviewOpen, categoryManuallySet])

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
    if (name === 'category') {
      const hasValue = Boolean(value)
      setCategoryManuallySet(hasValue)
      manualCategoryTextRef.current = hasValue
        ? `${values.title.trim()}\n${values.description.trim()}`
        : ''
    }
  }

  const handleApplySuggestedSector = (sector) => {
    setValues((prev) => ({ ...prev, category: sector }))
    setCategoryManuallySet(true)
    manualCategoryTextRef.current = `${values.title.trim()}\n${values.description.trim()}`
    setHasFormError(false)
    setIsConfirmed(false)
    if (aiState.status === 'low_confidence' || aiState.status === 'ambiguous') {
      setAiState((prev) => ({
        ...prev,
        status: 'suggested',
        suggestedSector: sector,
      }))
    }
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
    aiAbortRef.current?.abort()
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
    manualCategoryTextRef.current = ''
    lastAnalyzedTextRef.current = ''
    setValues(getInitialValues())
    setErrors({})
    setTouched({})
    setHasFormError(false)
    setIsPreviewOpen(false)
    setIsConfirmed(false)
    setCategoryManuallySet(false)
    setVoiceState({
      status: 'idle',
      messageKey: '',
      errorDetail: '',
      interimTranscript: '',
      hasVoiceText: false,
    })
    setAiState({
      status: 'idle',
      suggestedSector: '',
      candidateSectors: [],
      recommendedDepartment: '',
      alternativeDepartments: [],
      confidence: null,
      confidenceType: '',
      detectedLanguage: '',
      explanation: '',
    })
    setVerificationState({ duplicate: null, screening: null })
    setContinueAsSeparate(false)
    setActiveFollowId('')
    setFollowNote('')
    setFollowFeedback({ type: '', message: '' })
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
      focusAndScrollTo(fieldRefs[invalidFields[0]].current)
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
    setIsPreviewOpen(false)
    setIsConfirmed(false)
    sectionTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const handleConfirmPreview = () => {
    setIsConfirmed(true)
  }

  const handleViewMatchedGrievance = (matchId) => {
    const sampleMatch = SAMPLE_GRIEVANCES.find((g) => g.id === matchId)
    if (sampleMatch && onViewExistingGrievance) {
      onViewExistingGrievance(sampleMatch)
    }
  }

  const handleSubmitFollow = async (matchId) => {
    setFollowFeedback({ type: '', message: '' })
    if (sessionToken) {
      const res = await followExistingGrievance({
        complaintId: matchId,
        note: followNote,
        sessionToken,
      })
      if (!res.ok) {
        setFollowFeedback({
          type: 'error',
          message: res.message || t('verification.followSavedPreview'),
        })
        return
      }
      setFollowFeedback({ type: 'success', message: t('verification.followSavedLive') })
      setFollowNote('')
      setActiveFollowId('')
      return
    }
    setFollowFeedback({ type: 'info', message: t('verification.followSavedPreview') })
    setFollowNote('')
    setActiveFollowId('')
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
              {aiState.recommendedDepartment &&
                values.category === aiState.suggestedSector && (
                  <>
                    {' '}
                    &middot; {t('dashboard.submit.ai.recommendedDepartment')}:{' '}
                    {aiState.recommendedDepartment}
                  </>
                )}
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

          {(verificationState.duplicate?.possible_duplicate || verificationState.screening) && (
            <div className="dash-modal-block">
              <h3 className="dash-subheading">{t('verification.previewSectionTitle')}</h3>
              {verificationState.duplicate?.possible_duplicate && (
                <p className="dash-detail-copy" style={{ marginBottom: '0.45rem' }}>
                  <strong>{t('verification.duplicateBannerTitle')}</strong> (
                  {verificationState.duplicate.similar_complaints?.[0]?.id})
                </p>
              )}
              {verificationState.screening && (
                <p className="dash-detail-copy">
                  <strong>{t('verification.riskLabel')}:</strong>{' '}
                  {t(`verification.riskLevels.${verificationState.screening.risk_category}`)} &middot;{' '}
                  {verificationState.screening.recommended_action}
                </p>
              )}
            </div>
          )}

          <div className="dash-form-actions">
            <button
              type="button"
              className="btn btn-primary btn-action"
              onClick={handleConfirmPreview}
            >
              {t('common.confirm')}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-action"
              onClick={handleEditPreview}
            >
              {t('common.edit')}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-action"
              onClick={handleReset}
            >
              {t('common.clearForm')}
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
              </div>

              <div className="auth-field">
                <label className="auth-label" htmlFor="grievance-category">
                  {t('dashboard.submit.categoryLabel')}
                  {aiState.suggestedSector &&
                    values.category === aiState.suggestedSector && (
                      <span className="dash-ai-inline-badge">{t('dashboard.submit.ai.badge')}</span>
                    )}
                  <span className="auth-required" aria-hidden="true">*</span>
                </label>
                <select
                  ref={fieldRefs.category}
                  id="grievance-category"
                  name="category"
                  className={`auth-input${visibleErrors.category ? ' auth-input-invalid' : ''}`}
                  value={values.category}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  aria-invalid={visibleErrors.category ? 'true' : 'false'}
                  aria-describedby={visibleErrors.category ? 'grievance-category-error' : undefined}
                >
                  <option value="">{t('dashboard.submit.categoryPlaceholder')}</option>
                  {GRIEVANCE_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {tCategory(category)}
                    </option>
                  ))}
                </select>
                {visibleErrors.category && (
                  <p id="grievance-category-error" className="auth-error" role="alert">
                    {visibleErrors.category}
                  </p>
                )}
              </div>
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

            {aiState.status !== 'idle' && (
              <div
                className={`dash-ai-panel dash-ai-${aiState.status}`}
                role={aiState.status === 'error' ? 'alert' : 'status'}
              >
                <div className="dash-ai-header">
                  <span className="dash-ai-badge">{t('dashboard.submit.ai.badge')}</span>
                  <span className="dash-ai-title">{t('dashboard.submit.ai.sectionTitle')}</span>
                </div>

                {aiState.status === 'loading' && (
                  <p className="dash-ai-text dash-ai-loading-row">
                    <span className="dash-spinner dash-spinner-dark" aria-hidden="true" />
                    <span>{t('dashboard.submit.ai.analyzing')}</span>
                  </p>
                )}

                {aiState.status === 'suggested' && (
                  <div className="dash-ai-body">
                    <p className="dash-ai-text">
                      <strong>{tCategory(aiState.suggestedSector)}</strong>
                      {aiState.recommendedDepartment && (
                        <>
                          {' '}
                          &mdash; {t('dashboard.submit.ai.recommendedDepartment')}:{' '}
                          <strong>{aiState.recommendedDepartment}</strong>
                        </>
                      )}
                    </p>
                    {aiState.confidence !== null && (
                      <p className="dash-ai-meta">
                        {t('dashboard.submit.ai.confidenceLabel')}:{' '}
                        <strong>{Math.round(aiState.confidence * 100)}%</strong> (
                        {t('dashboard.submit.ai.heuristicNote')})
                      </p>
                    )}
                    {categoryManuallySet && values.category !== aiState.suggestedSector ? (
                      <div className="dash-ai-actions">
                        <p className="dash-ai-meta">
                          {t('dashboard.submit.ai.manualOverride', {
                            sector: tCategory(aiState.suggestedSector),
                          })}
                        </p>
                        <button
                          type="button"
                          className="dash-ai-chip-btn"
                          onClick={() => handleApplySuggestedSector(aiState.suggestedSector)}
                        >
                          {t('dashboard.submit.ai.useSuggestionBtn')}
                        </button>
                      </div>
                    ) : (
                      <p className="dash-ai-meta">{t('dashboard.submit.ai.autoApplied')}</p>
                    )}
                  </div>
                )}

                {aiState.status === 'low_confidence' && (
                  <div className="dash-ai-body">
                    <p className="dash-ai-text">
                      {t('dashboard.submit.ai.lowConfidence', {
                        sector: tCategory(aiState.suggestedSector),
                      })}
                    </p>
                    {aiState.recommendedDepartment && (
                      <p className="dash-ai-meta">
                        {t('dashboard.submit.ai.recommendedDepartment')}:{' '}
                        <strong>{aiState.recommendedDepartment}</strong>
                      </p>
                    )}
                    {aiState.confidence !== null && (
                      <p className="dash-ai-meta">
                        {t('dashboard.submit.ai.confidenceLabel')}:{' '}
                        <strong>{Math.round(aiState.confidence * 100)}%</strong> (
                        {t('dashboard.submit.ai.heuristicNote')})
                      </p>
                    )}
                    <div className="dash-ai-actions">
                      <button
                        type="button"
                        className="dash-ai-chip-btn"
                        onClick={() => handleApplySuggestedSector(aiState.suggestedSector)}
                      >
                        {t('dashboard.submit.ai.confirmBtn', {
                          sector: tCategory(aiState.suggestedSector),
                        })}
                      </button>
                    </div>
                  </div>
                )}

                {aiState.status === 'ambiguous' && (
                  <div className="dash-ai-body">
                    <p className="dash-ai-text">{t('dashboard.submit.ai.ambiguous')}</p>
                    <div className="dash-ai-actions">
                      {aiState.candidateSectors.map((sector) => (
                        <button
                          key={sector}
                          type="button"
                          className="dash-ai-chip-btn"
                          onClick={() => handleApplySuggestedSector(sector)}
                        >
                          {tCategory(sector)}
                        </button>
                      ))}
                    </div>
                    {aiState.alternativeDepartments.length > 0 && (
                      <p className="dash-ai-meta">
                        {t('dashboard.submit.ai.recommendedDepartment')}:{' '}
                        {aiState.alternativeDepartments.join(', ')}
                      </p>
                    )}
                  </div>
                )}

                {aiState.status === 'insufficient_evidence' && (
                  <p className="dash-ai-text">
                    {t('dashboard.submit.ai.insufficientEvidence')}
                  </p>
                )}

                {aiState.status === 'needs_translation' && (
                  <p className="dash-ai-text">
                    {t('dashboard.submit.ai.needsTranslation', {
                      language: aiState.detectedLanguage || 'non-English',
                    })}
                  </p>
                )}

                {aiState.status === 'error' && (
                  <div className="dash-ai-body">
                    <p className="dash-ai-text">{t('dashboard.submit.ai.unavailable')}</p>
                    {aiState.explanation && (
                      <p className="dash-ai-meta">
                        <strong>{t('dashboard.submit.ai.errorDetailLabel')}</strong>{' '}
                        {aiState.explanation}
                      </p>
                    )}
                    <div className="dash-ai-actions">
                      <button
                        type="button"
                        className="dash-ai-chip-btn"
                        onClick={() =>
                          runAiAnalysis(values.title, values.description, { force: true })
                        }
                      >
                        {t('dashboard.submit.ai.retryBtn')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {verificationState.duplicate?.possible_duplicate &&
              verificationState.duplicate.similar_complaints?.length > 0 && (
                <div className="dash-verif-card dash-verif-duplicate" role="status">
                  <div className="dash-verif-header">
                    <span className="dash-verif-badge dash-verif-badge-warn">
                      {t('verification.duplicateBannerTitle')}
                    </span>
                  </div>
                  <p className="dash-verif-note">
                    {t('verification.duplicateBannerNote')}
                  </p>

                  {verificationState.duplicate.similar_complaints.slice(0, 3).map((match) => (
                    <div key={match.id} className="dash-verif-match">
                      <div className="dash-verif-match-top">
                        <strong>
                          {match.id} &mdash; {match.title || match.id}
                        </strong>
                        <span className="dash-verif-score">
                          {t('verification.similarityLabel')}: {Math.round(match.similarity * 100)}%
                          {match.distance_km !== null && match.distance_km !== undefined && (
                            <>
                              {' '}
                              &middot; {t('verification.distanceLabel')}:{' '}
                              {match.distance_km < 1
                                ? `${Math.round((match.distance_meters ?? match.distance_km * 1000))} m`
                                : `${match.distance_km.toFixed(2)} km`}
                            </>
                          )}
                        </span>
                      </div>
                      <p className="dash-verif-meta">
                        {t('verification.statusLabel')}: <strong>{match.status || 'submitted'}</strong>
                      </p>
                      {match.explanation && (
                        <p className="dash-verif-explanation">{match.explanation}</p>
                      )}
                      <div className="dash-verif-actions">
                        {onViewExistingGrievance &&
                          SAMPLE_GRIEVANCES.some((g) => g.id === match.id) && (
                            <button
                              type="button"
                              className="dash-ai-chip-btn"
                              onClick={() => handleViewMatchedGrievance(match.id)}
                            >
                              {t('verification.viewExistingBtn')}
                            </button>
                          )}
                        <button
                          type="button"
                          className="dash-ai-chip-btn"
                          onClick={() =>
                            setActiveFollowId((prev) => (prev === match.id ? '' : match.id))
                          }
                        >
                          {t('verification.followBtn')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-action dash-btn-sm"
                          onClick={() => setContinueAsSeparate(true)}
                        >
                          {t('verification.continueSeparateBtn')}
                        </button>
                      </div>

                      {activeFollowId === match.id && (
                        <div className="dash-verif-follow-box">
                          <label
                            className="auth-label"
                            htmlFor={`follow-note-${match.id}`}
                          >
                            {t('verification.followNoteLabel')}
                          </label>
                          <textarea
                            id={`follow-note-${match.id}`}
                            rows="2"
                            className="auth-input dash-textarea"
                            value={followNote}
                            onChange={(e) => setFollowNote(e.target.value)}
                            placeholder={t('verification.followNotePlaceholder')}
                          />
                          <button
                            type="button"
                            className="btn btn-primary btn-action dash-btn-sm"
                            style={{ marginTop: '0.45rem' }}
                            onClick={() => handleSubmitFollow(match.id)}
                          >
                            {t('verification.submitFollowBtn')}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}

                  {followFeedback.message && (
                    <p
                      className={`dash-verif-feedback dash-verif-feedback-${followFeedback.type}`}
                      role="status"
                    >
                      {followFeedback.message}
                    </p>
                  )}
                  {continueAsSeparate && (
                    <p className="dash-verif-feedback dash-verif-feedback-info" role="status">
                      {t('verification.separateConfirmedNote')}
                    </p>
                  )}
                </div>
              )}

            {verificationState.screening && (
              <div
                className={`dash-verif-card dash-verif-risk-${verificationState.screening.risk_category.toLowerCase()}`}
                role="status"
              >
                <div className="dash-verif-header">
                  <span className="dash-verif-title">{t('verification.screeningTitle')}</span>
                  <span
                    className={`dash-verif-badge dash-verif-risk-badge-${verificationState.screening.risk_category.toLowerCase()}`}
                  >
                    {t('verification.riskLabel')}:{' '}
                    {t(`verification.riskLevels.${verificationState.screening.risk_category}`)}
                  </span>
                </div>
                <p className="dash-verif-meta">
                  <strong>{t('verification.recommendedActionLabel')}:</strong>{' '}
                  {verificationState.screening.recommended_action}
                </p>
                {verificationState.screening.warning_signals?.length > 0 ? (
                  <ul className="dash-verif-signals">
                    {verificationState.screening.warning_signals.map((sig, idx) => (
                      <li key={`${sig.code}-${idx}`}>{sig.message}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="dash-verif-explanation">{t('verification.noSignals')}</p>
                )}
                <p className="dash-verif-disclaimer">
                  {t('verification.uncalibratedNote', {
                    index: Number(verificationState.screening.heuristic_risk_index || 0).toFixed(2),
                  })}
                </p>
              </div>
            )}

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
