import { useEffect, useState } from 'react'
import './App.css'
import CitizenLoginPage from './components/CitizenLoginPage.jsx'
import CitizenRegisterPage from './components/CitizenRegisterPage.jsx'
import OfficialLoginPage from './components/OfficialLoginPage.jsx'
import CitizenDashboard from './components/dashboard/CitizenDashboard.jsx'

const HASH_TO_VIEW = {
  '#login': 'citizen-login',
  '#register': 'citizen-register',
  '#official-login': 'official-login',
  '#dashboard': 'dashboard',
}

const VIEW_TO_HASH = {
  home: '#welcome',
  'citizen-login': '#login',
  'citizen-register': '#register',
  'official-login': '#official-login',
  dashboard: '#dashboard',
}

function getViewFromHash() {
  return HASH_TO_VIEW[window.location.hash] || 'home'
}

function App() {
  const [activeView, setActiveView] = useState(getViewFromHash)

  useEffect(() => {
    const handleHashChange = () => {
      setActiveView(getViewFromHash())
    }
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [])

  const navigate = (view) => {
    const nextHash = VIEW_TO_HASH[view] || '#welcome'
    setActiveView(view)
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  if (activeView === 'dashboard') {
    return <CitizenDashboard onNavigateHome={() => navigate('home')} />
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
          <span className="brand-name">JanMitra</span>
        </button>

        <nav className="nav-links" aria-label="Primary Navigation">
          <a
            href="#welcome"
            onClick={(event) => {
              event.preventDefault()
              navigate('home')
            }}
          >
            Home
          </a>
          <a
            href="#how-it-works"
            onClick={() => {
              if (activeView !== 'home') {
                setActiveView('home')
              }
            }}
          >
            How It Works
          </a>
          <button
            type="button"
            className="nav-link-btn"
            onClick={() => navigate('dashboard')}
          >
            Dashboard Preview
          </button>
          <button
            type="button"
            className={`nav-link-btn${activeView === 'official-login' ? ' nav-link-btn-active' : ''}`}
            onClick={() => navigate('official-login')}
          >
            Official Login
          </button>
          <button
            type="button"
            className={`nav-link-btn${activeView === 'citizen-login' ? ' nav-link-btn-active' : ''}`}
            onClick={() => navigate('citizen-login')}
          >
            Citizen Login
          </button>
          <button
            type="button"
            className={`nav-cta nav-cta-btn${activeView === 'citizen-register' ? ' nav-cta-active' : ''}`}
            onClick={() => navigate('citizen-register')}
          >
            Register
          </button>
        </nav>
      </header>

      <main className={activeView === 'home' ? '' : 'main-auth'}>
        {activeView === 'citizen-login' && (
          <CitizenLoginPage key="citizen-login" onNavigate={navigate} />
        )}
        {activeView === 'citizen-register' && (
          <CitizenRegisterPage key="citizen-register" onNavigate={navigate} />
        )}
        {activeView === 'official-login' && (
          <OfficialLoginPage key="official-login" onNavigate={navigate} />
        )}

        {activeView === 'home' && (
          <>
            <section id="welcome" className="hero">
              <span className="badge">AI-Assisted Citizen Grievance Classification &amp; Routing</span>
              <h1>Faster, Transparent Public Grievance Resolution</h1>
              <p className="hero-subtitle">
                JanMitra helps citizens submit grievances in plain language while automatically
                classifying urgency, identifying the right department, and routing cases for
                timely action.
              </p>
              <div className="hero-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-action"
                  onClick={() => navigate('citizen-register')}
                >
                  File a Grievance
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-action"
                  onClick={() => navigate('citizen-login')}
                >
                  Citizen Sign In
                </button>
              </div>
              <p className="hero-official-link">
                Government department officer?{' '}
                <button
                  type="button"
                  className="hero-inline-btn"
                  onClick={() => navigate('official-login')}
                >
                  Sign in via Official Login
                </button>
              </p>
            </section>

            <section id="how-it-works" className="highlights">
              <div className="card">
                <h2>1. Submit</h2>
                <p>Citizens report civic issues through a simple, accessible interface.</p>
              </div>
              <div className="card">
                <h2>2. Classify</h2>
                <p>Our AI service categorizes the complaint and assesses priority automatically.</p>
              </div>
              <div className="card">
                <h2>3. Route</h2>
                <p>Cases are dispatched to the responsible department with full tracking.</p>
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="footer">
        <p>JanMitra &middot; AI-Assisted Citizen Grievance Portal</p>
      </footer>
    </div>
  )
}

export default App
