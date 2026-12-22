import { useLanguage } from '../i18n/LanguageContext.jsx'
import './LanguageSelectionScreen.css'

function LanguageSwitcher({ id = 'language-switcher', showLabel = false }) {
  const { language, setLanguage, languages, t } = useLanguage()

  return (
    <div className="lang-switcher">
      {showLabel && (
        <label htmlFor={id} className="lang-switcher-label">
          {t('common.language')}:
        </label>
      )}
      <select
        id={id}
        className="lang-switcher-select"
        value={language}
        aria-label={t('common.changeLanguage')}
        onChange={(event) => setLanguage(event.target.value, { persist: true })}
      >
        {languages.map((item) => (
          <option key={item.code} value={item.code}>
            {item.nativeLabel}
          </option>
        ))}
      </select>
    </div>
  )
}

export default LanguageSwitcher
