import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import {
  LANGUAGE_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  translateKey,
} from './translations.js'

const VALID_CODES = new Set(SUPPORTED_LANGUAGES.map((item) => item.code))

function readStoredLanguage() {
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY)
    if (saved && VALID_CODES.has(saved)) {
      return saved
    }
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
  return null
}

const LanguageContext = createContext(null)

export function LanguageProvider({ children }) {
  const [savedLanguage, setSavedLanguage] = useState(readStoredLanguage)
  const [language, setLanguageState] = useState(() => savedLanguage || 'en')

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  const setLanguage = useCallback((nextCode, { persist = true } = {}) => {
    if (!VALID_CODES.has(nextCode)) return
    setLanguageState(nextCode)
    if (persist) {
      setSavedLanguage(nextCode)
      try {
        window.localStorage.setItem(LANGUAGE_STORAGE_KEY, nextCode)
      } catch {
        // Ignore storage write errors.
      }
    }
  }, [])

  const t = useCallback(
    (key, params) => translateKey(language, key, params),
    [language]
  )

  const tCategory = useCallback(
    (category) => translateKey(language, `categories.${category}`),
    [language]
  )

  const tStatus = useCallback(
    (status) => translateKey(language, `statuses.${status}`),
    [language]
  )

  const value = useMemo(
    () => ({
      language,
      hasSelectedLanguage: savedLanguage !== null,
      setLanguage,
      t,
      tCategory,
      tStatus,
      languages: SUPPORTED_LANGUAGES,
    }),
    [language, savedLanguage, setLanguage, t, tCategory, tStatus]
  )

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  )
}

export function useLanguage() {
  const context = useContext(LanguageContext)
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider.')
  }
  return context
}
