import { useLanguage } from '../i18n/LanguageContext.jsx'
import LanguageSwitcher from './LanguageSwitcher.jsx'
import './Auth.css'

function AuthLayout({
  activeView,
  onNavigate,
  badge,
  title,
  subtitle,
  variant = 'citizen',
  children,
  footerLinks,
  integrationNote,
}) {
  const { t } = useLanguage()
  const isOfficial = variant === 'official' || variant === 'hod'

  const authTabs = [
    { key: 'citizen-login', label: t('auth.tabCitizenLogin') },
    { key: 'citizen-register', label: t('auth.tabCitizenRegister') },
    { key: 'official-login', label: t('auth.tabOfficialLogin') },
    { key: 'hod-login', label: 'HOD Login' },
  ]

  return (
    <section className="auth-section" aria-labelledby="auth-page-title">
      <div className="auth-container">
        <div className="auth-top-bar">
          <button
            type="button"
            className="auth-back-link"
            onClick={() => onNavigate('home')}
          >
            <span aria-hidden="true">&larr;</span> {t('common.backToHome')}
          </button>
          <LanguageSwitcher id={`auth-lang-${activeView}`} />
        </div>

        <div className={`auth-card${isOfficial ? ' auth-card-official' : ''}`}>
          <div className="auth-tabs" role="tablist" aria-label={t('auth.tabCitizenLogin')}>
            {authTabs.map((tab) => {
              const isActive = activeView === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`auth-tab${isActive ? ' auth-tab-active' : ''}`}
                  onClick={() => onNavigate(tab.key)}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>

          <div className="auth-card-body">
            <div className="auth-header">
              <span className={`auth-badge${isOfficial ? ' auth-badge-official' : ''}`}>
                {isOfficial && (
                  <svg
                    className="auth-badge-icon"
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  </svg>
                )}
                {badge}
              </span>
              <h1 id="auth-page-title" className="auth-title">
                {title}
              </h1>
              <p className="auth-subtitle">{subtitle}</p>
            </div>

            {children}

            <p className="auth-integration-note">
              {integrationNote ?? t('auth.integrationNote')}
            </p>
          </div>

          {footerLinks && <div className="auth-card-footer">{footerLinks}</div>}
        </div>
      </div>
    </section>
  )
}

export default AuthLayout
