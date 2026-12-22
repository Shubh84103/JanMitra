import { useEffect, useState } from 'react'
import './App.css'
import CitizenDashboard from './components/dashboard/CitizenDashboard.jsx'
import HodDashboard from './components/dashboard/HodDashboard.jsx'
import OfficialDashboard from './components/dashboard/OfficialDashboard.jsx'
import CitizenLoginPage from './components/CitizenLoginPage.jsx'
import CitizenRegisterPage from './components/CitizenRegisterPage.jsx'
import HodLoginPage from './components/HodLoginPage.jsx'
import LanguageSelectionScreen from './components/LanguageSelectionScreen.jsx'
import LanguageSwitcher from './components/LanguageSwitcher.jsx'
import OfficialLoginPage from './components/OfficialLoginPage.jsx'
import OfficialReviewPortal from './components/official/OfficialReviewPortal.jsx'
import { useLanguage } from './i18n/LanguageContext.jsx'
import { clearOfficialSession, getOfficialSession } from './utils/authApi.js'

const HASH_TO_VIEW = {
  '#language': 'language',
  '#welcome': 'home',
  '#how-it-works': 'home',
  '#login': 'citizen-login',
  '#register': 'citizen-register',
  '#official-login': 'official-login',
  '#hod-login': 'hod-login',
  '#official-review': 'official-review',
  '#dashboard': 'dashboard',
  '#official-dashboard': 'official-dashboard',
  '#hod-dashboard': 'hod-dashboard',
}

const VIEW_TO_HASH = {
  language: '#language',
  home: '#welcome',
  'citizen-login': '#login',
  'citizen-register': '#register',
  'official-login': '#official-login',
  'hod-login': '#hod-login',
  'official-review': '#official-review',
  dashboard: '#dashboard',
  'official-dashboard': '#official-dashboard',
  'hod-dashboard': '#hod-dashboard',
}

function getViewFromHash(hasSelectedLanguage) {
  const mapped = HASH_TO_VIEW[window.location.hash]
  if (mapped) return mapped
  // First-time visitors without a saved language preference see the language screen first.
  if (!hasSelectedLanguage) return 'language'
  return 'home'
}

function hasCitizenSession() {
  try {
    return Boolean(
      sessionStorage.getItem('janmitra_user') ||
        sessionStorage.getItem('janmitra_access_token')
    )
  } catch {
    return false
  }
}

function clearCitizenSession() {
  sessionStorage.removeItem('janmitra_user')
  sessionStorage.removeItem('janmitra_access_token')
  sessionStorage.removeItem('janmitra_refresh_token')
  sessionStorage.removeItem('janmitra_expires_at')
}

function App() {
  const { hasSelectedLanguage, t } = useLanguage()
  const [activeView, setActiveView] = useState(() =>
    getViewFromHash(hasSelectedLanguage)
  )

  useEffect(() => {
    const handleHashChange = () => {
      const next = getViewFromHash(hasSelectedLanguage)
      if (next === 'dashboard' && !hasCitizenSession()) {
        setActiveView('citizen-login')
        window.location.hash = '#login'
        return
      }
      if (next === 'official-dashboard' && getOfficialSession()?.user?.role !== 'OFFICIAL') {
        setActiveView('official-login')
        window.location.hash = '#official-login'
        return
      }
      if (next === 'hod-dashboard' && getOfficialSession()?.user?.role !== 'HOD') {
        setActiveView('hod-login')
        window.location.hash = '#hod-login'
        return
      }
      setActiveView(next)
    }
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [hasSelectedLanguage])

  const navigate = (view) => {
    let targetView = view
    if (view === 'dashboard' && !hasCitizenSession()) {
      targetView = 'citizen-login'
    } else if (
      view === 'official-dashboard' &&
      getOfficialSession()?.user?.role !== 'OFFICIAL'
    ) {
      targetView = 'official-login'
    } else if (view === 'hod-dashboard' && getOfficialSession()?.user?.role !== 'HOD') {
      targetView = 'hod-login'
    }
    const nextHash = VIEW_TO_HASH[targetView] || '#welcome'
    setActiveView(targetView)
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const navigateToHowItWorks = (event) => {
    event?.preventDefault()
    setActiveView('home')
    if (window.location.hash !== '#how-it-works') {
      window.location.hash = '#how-it-works'
    }
    setTimeout(() => {
      document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' })
    }, 50)
  }

  const handleRegistrationSuccess = (user, sessionToken) => {
    try {
      if (user) {
        sessionStorage.setItem('janmitra_user', JSON.stringify(user))
      }
      if (sessionToken) {
        sessionStorage.setItem('janmitra_access_token', sessionToken)
      }
    } catch {
      // Ignore storage write errors
    }
    navigate('dashboard')
  }

  const handleLogout = () => {
    clearCitizenSession()
    navigate('citizen-login')
  }

  const handleOfficialLogout = () => {
    clearOfficialSession()
    navigate('official-login')
  }

  const handleHodLogout = () => {
    clearOfficialSession()
    navigate('hod-login')
  }

  if (activeView === 'language') {
    return (
      <LanguageSelectionScreen
        onContinue={() => navigate('citizen-login')}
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
    if (!hasCitizenSession()) {
      return (
        <div className="app-shell">
          <main className="main-auth">
            <CitizenLoginPage key="citizen-login" onNavigate={navigate} />
          </main>
        </div>
      )
    }
    return (
      <CitizenDashboard
        onNavigateHome={() => navigate('home')}
        onLogout={handleLogout}
      />
    )
  }

  if (activeView === 'official-dashboard') {
    if (getOfficialSession()?.user?.role !== 'OFFICIAL') {
      return (
        <div className="app-shell">
          <main className="main-auth">
            <OfficialLoginPage key="official-login" onNavigate={navigate} />
          </main>
        </div>
      )
    }
    return (
      <OfficialDashboard
        onNavigateHome={() => navigate('home')}
        onOpenReviewPortal={() => navigate('official-review')}
        onLogout={handleOfficialLogout}
      />
    )
  }

  if (activeView === 'hod-dashboard') {
    if (getOfficialSession()?.user?.role !== 'HOD') {
      return (
        <div className="app-shell">
          <main className="main-auth">
            <HodLoginPage key="hod-login" onNavigate={navigate} />
          </main>
        </div>
      )
    }
    return (
      <HodDashboard
        onNavigateHome={() => navigate('home')}
        onLogout={handleHodLogout}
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
          <button
            type="button"
            className={`nav-link-btn${activeView === 'home' ? ' nav-link-btn-active' : ''}`}
            onClick={() => navigate('home')}
          >
            {t('nav.home')}
          </button>
          <a href="#how-it-works" onClick={navigateToHowItWorks}>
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
            className={`nav-link-btn${activeView === 'hod-login' ? ' nav-link-btn-active' : ''}`}
            onClick={() => navigate('hod-login')}
          >
            HOD Login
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
        {activeView === 'hod-login' && (
          <HodLoginPage key="hod-login" onNavigate={navigate} />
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
                {' · '}
                <button
                  type="button"
                  className="hero-inline-btn"
                  onClick={() => navigate('hod-login')}
                >
                  HOD Login
                </button>
              </p>
            </section>

            <section id="how-it-works" className="home-section">
              <h2 className="home-section-title">{t('nav.howItWorks')}</h2>
              <div className="highlights">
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
              </div>
            </section>

            <section className="home-section" aria-label="Role-based portals">
              <h2 className="home-section-title">Access JanMitra Portals</h2>
              <div className="portal-grid">
                <article className="card portal-card">
                  <span className="portal-pill">Citizens</span>
                  <h3>Citizen Portal</h3>
                  <p>
                    Register, sign in with OTP, submit voice or text grievances, find your nearest Sachivalayam, and track Before &amp; After resolution updates.
                  </p>
                  <div className="portal-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-action"
                      onClick={() => navigate('citizen-login')}
                    >
                      Citizen Sign In
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-action"
                      onClick={() => navigate('citizen-register')}
                    >
                      Register
                    </button>
                  </div>
                </article>

                <article className="card portal-card">
                  <span className="portal-pill">Department Officials</span>
                  <h3>Official Portal</h3>
                  <p>
                    Sign in with your Government UID to manage assigned department grievances, coordinate field workers, and review AI verification queues.
                  </p>
                  <div className="portal-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-action"
                      onClick={() => navigate('official-login')}
                    >
                      Official Login
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-action"
                      onClick={() => navigate('official-review')}
                    >
                      AI Review Portal
                    </button>
                  </div>
                </article>

                <article className="card portal-card">
                  <span className="portal-pill">Department Heads</span>
                  <h3>HOD Analytics Portal</h3>
                  <p>
                    Monitor city-wide category trends, inspect individual official grievance resolution performance, and oversee department-level SLAs.
                  </p>
                  <div className="portal-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-action"
                      onClick={() => navigate('hod-login')}
                    >
                      HOD Login
                    </button>
                  </div>
                </article>
              </div>
            </section>

            <section className="home-section" aria-label="AI and civic capabilities">
              <h2 className="home-section-title">AI &amp; Civic Platform Capabilities</h2>
              <div className="capabilities-grid">
                <div className="card">
                  <h3>Multilingual Classification &amp; Routing</h3>
                  <p>
                    Supports English, Telugu, and Hindi grievance text with automatic category detection, priority assessment, and department routing.
                  </p>
                </div>
                <div className="card">
                  <h3>Duplicate &amp; Risk Screening</h3>
                  <p>
                    Flags geo-aware duplicate candidates and uncalibrated risk signals for human-in-the-loop review without ever deleting citizen complaints.
                  </p>
                </div>
                <div className="card">
                  <h3>Know Your Sachivalayam</h3>
                  <p>
                    Locate your nearest Grama or Ward Sachivalayam via GPS or manual selection and view verified office and officer details.
                  </p>
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <p className="footer-brand">{t('brand.footer')}</p>
          <div className="footer-links">
            <button type="button" className="footer-link-btn" onClick={() => navigate('home')}>
              Home
            </button>
            <button type="button" className="footer-link-btn" onClick={navigateToHowItWorks}>
              How It Works
            </button>
            <button type="button" className="footer-link-btn" onClick={() => navigate('citizen-login')}>
              Citizen Login
            </button>
            <button type="button" className="footer-link-btn" onClick={() => navigate('citizen-register')}>
              Register
            </button>
            <button type="button" className="footer-link-btn" onClick={() => navigate('official-login')}>
              Official Login
            </button>
            <button type="button" className="footer-link-btn" onClick={() => navigate('hod-login')}>
              HOD Login
            </button>
            <button type="button" className="footer-link-btn" onClick={() => navigate('official-review')}>
              Verification Portal
            </button>
          </div>
        </div>
      </footer>
    </div>
  )
}

export default App
