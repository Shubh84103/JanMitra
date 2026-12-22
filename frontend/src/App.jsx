import { useEffect, useState } from 'react'
import './App.css'
import CitizenDashboard from './components/dashboard/CitizenDashboard.jsx'
import CitizenLoginPage from './components/CitizenLoginPage.jsx'
import CitizenRegisterPage from './components/CitizenRegisterPage.jsx'
import LanguageSelectionScreen from './components/LanguageSelectionScreen.jsx'
import LanguageSwitcher from './components/LanguageSwitcher.jsx'
import OfficialLoginPage from './components/OfficialLoginPage.jsx'
import OfficialReviewPortal from './components/official/OfficialReviewPortal.jsx'
import { useLanguage } from './i18n/LanguageContext.jsx'

const HASH_TO_VIEW = {
  '#language': 'language',
  '#login': 'citizen-login',
  '#register': 'citizen-register',
  '#official-login': 'official-login',
  '#official-review': 'official-review',
  '#dashboard': 'dashboard',
}

const VIEW_TO_HASH = {
  language: '#language',
  home: '#welcome',
  'citizen-login': '#login',
  'citizen-register': '#register',
  'official-login': '#official-login',
  'official-review': '#official-review',
  dashboard: '#dashboard',
}

function getViewFromHash(hasSelectedLanguage) {
  const mapped = HASH_TO_VIEW[window.location.hash]
  if (mapped) return mapped
  // First-time visitors without a saved language preference see the language screen first.
  if (!hasSelectedLanguage) return 'language'
  return 'home'
}

const SESSION_STORAGE_KEY = 'janmitra_citizen_session'

function readStoredSession() {
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed && parsed.user && parsed.user.phone) {
      return parsed
    }
  } catch {
    // Ignore storage read errors.
  }
  return null
}

function App() {
  const { hasSelectedLanguage, t } = useLanguage()
  const [citizenSession, setCitizenSession] = useState(readStoredSession)
  const [activeView, setActiveView] = useState(() =>
    getViewFromHash(hasSelectedLanguage)
  )

  useEffect(() => {
    const handleHashChange = () => {
      setActiveView(getViewFromHash(hasSelectedLanguage))
    }
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [hasSelectedLanguage])

  const navigate = (view) => {
    const nextHash = VIEW_TO_HASH[view] || '#welcome'
    setActiveView(view)
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleRegistrationSuccess = (user, sessionToken) => {
    const nextSession = { user, sessionToken }
    setCitizenSession(nextSession)
    try {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(nextSession))
    } catch {
      // Ignore storage write errors.
    }
    navigate('dashboard')
  }

  const handleLogout = () => {
    setCitizenSession(null)
    try {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY)
    } catch {
      // Ignore storage write errors.
    }
    navigate('home')
  }

  if (activeView === 'language') {
    return (
      <LanguageSelectionScreen
        onContinue={() => navigate('citizen-register')}
      />
    )
  }

  if (activeView === 'official-review') {
    return (
      <OfficialReviewPortal
        onNavigateHome={() => navigate('home')}
        onNavigate={navigate}
        sessionToken={null}
      />
    )
  }

  if (activeView === 'dashboard') {
    return (
      <CitizenDashboard
        citizen={citizenSession?.user || null}
        sessionToken={citizenSession?.sessionToken || null}
        onNavigateHome={() => navigate('home')}
        onLogout={handleLogout}
      />
    )
  }

  return (
    <div className="app-shell">
      <header className="navbar">
        <button
          type="button"
          className="nav-brand nav-brand-btn"
          onClick={() => navigate('home')}
        >
          <span className="brand-mark" aria-hidden="true">JM</span>
          <span className="brand-name">{t('brand.name')}</span>
        </button>

        <nav className="nav-links" aria-label={t('nav.home')}>
          <a
            href="#welcome"
            onClick={(event) => {
              event.preventDefault()
              navigate('home')
            }}
          >
            {t('nav.home')}
          </a>
          <a
            href="#how-it-works"
            onClick={() => {
              if (activeView !== 'home') {
                setActiveView('home')
              }
            }}
          >
            {t('nav.howItWorks')}
          </a>
          <button
            type="button"
            className="nav-link-btn"
            onClick={() => navigate('dashboard')}
          >
            {t('nav.dashboardPreview')}
          </button>
          <button
            type="button"
            className={`nav-link-btn${activeView === 'official-login' ? ' nav-link-btn-active' : ''}`}
            onClick={() => navigate('official-login')}
          >
            {t('nav.officialLogin')}
          </button>
          <button
            type="button"
            className={`nav-link-btn${activeView === 'citizen-login' ? ' nav-link-btn-active' : ''}`}
            onClick={() => navigate('citizen-login')}
          >
            {t('nav.citizenLogin')}
          </button>
          <button
            type="button"
            className={`nav-cta nav-cta-btn${activeView === 'citizen-register' ? ' nav-cta-active' : ''}`}
            onClick={() => navigate('citizen-register')}
          >
            {t('nav.register')}
          </button>
          <LanguageSwitcher id="navbar-language-switcher" />
        </nav>
      </header>

      <main className={activeView === 'home' ? '' : 'main-auth'}>
        {activeView === 'citizen-login' && (
          <CitizenLoginPage key="citizen-login" onNavigate={navigate} />
        )}
        {activeView === 'citizen-register' && (
          <CitizenRegisterPage
            key="citizen-register"
            onNavigate={navigate}
            onRegistrationSuccess={handleRegistrationSuccess}
          />
        )}
        {activeView === 'official-login' && (
          <OfficialLoginPage key="official-login" onNavigate={navigate} />
        )}

        {activeView === 'home' && (
          <>
            <section id="welcome" className="hero">
              <span className="badge">{t('landing.badge')}</span>
              <h1>{t('landing.heroTitle')}</h1>
              <p className="hero-subtitle">{t('landing.heroSubtitle')}</p>
              <div className="hero-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-action"
                  onClick={() => navigate('citizen-register')}
                >
                  {t('landing.fileGrievance')}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-action"
                  onClick={() => navigate('citizen-login')}
                >
                  {t('landing.citizenSignIn')}
                </button>
              </div>
              <p className="hero-official-link">
                {t('landing.officialPrompt')}{' '}
                <button
                  type="button"
                  className="hero-inline-btn"
                  onClick={() => navigate('official-login')}
                >
                  {t('landing.officialLink')}
                </button>
              </p>
            </section>

            <section id="how-it-works" className="highlights">
              <div className="card">
                <h2>{t('landing.step1Title')}</h2>
                <p>{t('landing.step1Body')}</p>
              </div>
              <div className="card">
                <h2>{t('landing.step2Title')}</h2>
                <p>{t('landing.step2Body')}</p>
              </div>
              <div className="card">
                <h2>{t('landing.step3Title')}</h2>
                <p>{t('landing.step3Body')}</p>
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="footer">
        <p>{t('brand.footer')}</p>
      </footer>
    </div>
  )
}

export default App
