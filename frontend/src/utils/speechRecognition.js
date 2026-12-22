export const SPEECH_LOCALES = {
  en: 'en-IN',
  te: 'te-IN',
  hi: 'hi-IN',
}

export function getSpeechLocale(languageCode) {
  return SPEECH_LOCALES[languageCode] || SPEECH_LOCALES.en
}

export function getSpeechRecognitionConstructor() {
  if (typeof window === 'undefined') {
    return null
  }
  return window.SpeechRecognition || window.webkitSpeechRecognition || null
}

export function isSpeechRecognitionSupported() {
  return getSpeechRecognitionConstructor() !== null
}

export function appendTranscript(existingText, spokenChunk) {
  const cleanChunk = (spokenChunk || '').trim()
  if (!cleanChunk) {
    return existingText || ''
  }
  const base = existingText || ''
  if (!base.trim()) {
    return cleanChunk
  }
  const needsSpace = !/\s$/.test(base)
  return `${base}${needsSpace ? ' ' : ''}${cleanChunk}`
}

// Rebuilds the full session transcript from SpeechRecognitionEvent.results[0..n-1]
// while guarding against duplicate or cumulative finalized segments emitted by
// some browsers (notably Chrome on Android with continuous=true).
export function extractDeduplicatedTranscripts(results) {
  const finalChunks = []
  let interimTranscript = ''

  if (!results || typeof results.length !== 'number') {
    return { finalTranscript: '', interimTranscript: '' }
  }

  for (let i = 0; i < results.length; i += 1) {
    const resultItem = results[i]
    const transcript = (resultItem?.[0]?.transcript || '').replace(/\s+/g, ' ').trim()
    if (!transcript) continue

    if (resultItem.isFinal) {
      const lower = transcript.toLowerCase()
      const last = finalChunks.length > 0 ? finalChunks[finalChunks.length - 1] : ''
      const lastLower = last.toLowerCase()

      if (last && lower === lastLower) {
        // Exact duplicate final chunk — skip.
        continue
      }
      if (last && lower.startsWith(`${lastLower} `)) {
        // Cumulative replacement chunk — keep the longer version.
        finalChunks[finalChunks.length - 1] = transcript
        continue
      }
      if (last && lastLower.endsWith(` ${lower}`)) {
        // Suffix already included in previous finalized chunk — skip.
        continue
      }
      finalChunks.push(transcript)
    } else {
      interimTranscript = appendTranscript(interimTranscript, transcript)
    }
  }

  return {
    finalTranscript: finalChunks.join(' '),
    interimTranscript,
  }
}

export function mapSpeechErrorKey(errorCode) {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'dashboard.submit.voice.errorPermissionDenied'
    case 'audio-capture':
      return 'dashboard.submit.voice.errorNoMicrophone'
    case 'no-speech':
      return 'dashboard.submit.voice.errorNoSpeech'
    case 'network':
      return 'dashboard.submit.voice.errorNetwork'
    case 'aborted':
      return ''
    default:
      return 'dashboard.submit.voice.errorGeneric'
  }
}
