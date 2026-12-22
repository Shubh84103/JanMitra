import { useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext.jsx'
import './LanguageSelectionScreen.css'

function LanguageSelectionScreen({ onContinue }) {
  const { language, setLanguage, languages, t } = useLanguage()
  const [selected, setSelected] = useState(language || 'en')
  const [error, setError] = useState('')

  const handleSelect = (code) => {
    setSelected(code)
    setError('')
    // Preview the screen copy immediately without committing until Continue.
    setLanguage(code, { persist: false })
  }

  const handleContinue = () => {
    if (!selected) {
      setError(t('languageScreen.selectError'))
      return
    }
    setLanguage(selected, { persist: true })
    onContinue(selected)
  }

  return (
    <div className="lang-screen">
      <div className="lang-card">
        <div className="lang-brand">
          <span className="brand-mark lang-brand-mark" aria-hidden="true">JM</span>
          <span className="lang-brand-name">{t('brand.name')}</span>
        </div>

        <span className="badge lang-badge">{t('languageScreen.badge')}</span>
        <h1 className="lang-title">{t('languageScreen.title')}</h1>
        <p className="lang-subtitle">{t('languageScreen.subtitle')}</p>

        <div className="lang-options" role="radiogroup" aria-label={t('common.language')}>
          {languages.map((item) => {
            const isSelected = selected === item.code
            return (
              <button
                key={item.code}
                type="button"
                role="radio"
                aria-checked={isSelected}
                className={`lang-option${isSelected ? ' lang-option-selected' : ''}`}
                onClick={() => handleSelect(item.code)}
              >
                <span className="lang-option-native">{item.nativeLabel}</span>
                <span className="lang-option-label">{item.label}</span>
                <span className="lang-option-helper">{item.helper}</span>
              </button>
            )
          })}
        </div>

        {error && (
          <p className="auth-error lang-error" role="alert">
            {error}
          </p>
        )}

        <button
          type="button"
          className="btn btn-primary btn-action lang-continue-btn"
          onClick={handleContinue}
        >
          {t('common.continue')} &rarr;
        </button>

        <p className="lang-note">{t('languageScreen.note')}</p>
      </div>
    </div>
  )
}

export default LanguageSelectionScreen
