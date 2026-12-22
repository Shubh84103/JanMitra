import { useState } from 'react'
import { SAMPLE_GRIEVANCES } from '../../data/sampleGrievances.js'
import { useLanguage } from '../../i18n/LanguageContext.jsx'
import LanguageSwitcher from '../LanguageSwitcher.jsx'
import DashboardOverview from './DashboardOverview.jsx'
import GrievanceDetailModal from './GrievanceDetailModal.jsx'
import MyGrievancesSection from './MyGrievancesSection.jsx'
import ProfileSection from './ProfileSection.jsx'
import SubmitGrievanceSection from './SubmitGrievanceSection.jsx'
import TrackStatusSection from './TrackStatusSection.jsx'
import './CitizenDashboard.css'

const NAV_ITEMS = [
  { key: 'overview', labelKey: 'nav.overview', icon: 'grid' },
  { key: 'submit', labelKey: 'nav.submitGrievance', icon: 'plus' },
  { key: 'grievances', labelKey: 'nav.myGrievances', icon: 'list' },
  { key: 'track', labelKey: 'nav.trackStatus', icon: 'search' },
  { key: 'profile', labelKey: 'nav.profile', icon: 'user' },
]

function NavIcon({ name }) {
  const props = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    className: 'dash-nav-icon',
  }

  switch (name) {
    case 'grid':
      return (
        <svg {...props}>
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
        </svg>
      )
    case 'plus':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v8M8 12h8" />
        </svg>
      )
    case 'list':
      return (
        <svg {...props}>
          <path d="M8 6h13M8 12h13M8 18h13" />
          <circle cx="4" cy="6" r="1" />
          <circle cx="4" cy="12" r="1" />
          <circle cx="4" cy="18" r="1" />
        </svg>
      )
    case 'search':
      return (
        <svg {...props}>
          <circle cx="11" cy="11" r="7" />
          <path d="M21 21l-4.35-4.35" />
        </svg>
      )
    case 'user':
      return (
        <svg {...props}>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20c0-4 3.6-6 8-6s8 2 8 6" />
        </svg>
      )
    case 'logout':
      return (
        <svg {...props}>
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
      )
    default:
      return null
  }
}

function CitizenDashboard({ citizen = null, sessionToken = null, onNavigateHome, onLogout }) {
  const { t } = useLanguage()
  const [activeSection, setActiveSection] = useState('overview')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [selectedGrievance, setSelectedGrievance] = useState(null)
  const [trackQuery, setTrackQuery] = useState('')

  const handleSelectSection = (sectionKey) => {
    setActiveSection(sectionKey)
    setSidebarOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleTrackFromDetail = (grievanceId) => {
    setSelectedGrievance(null)
    setTrackQuery(grievanceId)
    handleSelectSection('track')
  }

  return (
    <div className="dash-shell">
      <header className="dash-topbar">
        <div className="dash-topbar-left">
          <button
            type="button"
            className="dash-menu-btn"
            onClick={() => setSidebarOpen((prev) => !prev)}
            aria-label={sidebarOpen ? t('nav.closeMenu') : t('nav.openMenu')}
            aria-expanded={sidebarOpen}
          >
            {sidebarOpen ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="nav-brand nav-brand-btn"
            onClick={onNavigateHome}
          >
            <span className="brand-mark" aria-hidden="true">JM</span>
            <span className="brand-name">{t('brand.name')}</span>
          </button>
          <span className="dash-portal-tag">{t('brand.citizenPortal')}</span>
        </div>

        <div className="dash-topbar-right">
          <LanguageSwitcher id="dashboard-header-lang" />
          <span className="dash-mode-badge">
            {citizen ? t('dashboard.profile.verifiedBadge') : t('brand.prototypeMode')}
          </span>
          <button
            type="button"
            className="dash-home-link"
            onClick={onNavigateHome}
          >
            {t('common.backToHome')}
          </button>
        </div>
      </header>

      <div className="dash-body">
        {sidebarOpen && (
          <div
            className="dash-sidebar-backdrop"
            aria-hidden="true"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        <aside
          className={`dash-sidebar${sidebarOpen ? ' dash-sidebar-open' : ''}`}
          aria-label={t('brand.citizenPortal')}
        >
          <nav className="dash-sidebar-nav">
            {NAV_ITEMS.map((item) => {
              const isActive = activeSection === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  className={`dash-nav-item${isActive ? ' dash-nav-item-active' : ''}`}
                  onClick={() => handleSelectSection(item.key)}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <NavIcon name={item.icon} />
                  <span>{t(item.labelKey)}</span>
                </button>
              )
            })}
          </nav>

          <div className="dash-sidebar-footer">
            <button
              type="button"
              className="dash-nav-item dash-nav-logout"
              onClick={onLogout || onNavigateHome}
            >
              <NavIcon name="logout" />
              <span>{t('nav.logout')}</span>
            </button>
          </div>
        </aside>

        <main className="dash-main">
          {activeSection === 'overview' && (
            <DashboardOverview
              grievances={SAMPLE_GRIEVANCES}
              onSelectSection={handleSelectSection}
              onViewGrievance={setSelectedGrievance}
            />
          )}
          {activeSection === 'submit' && (
            <SubmitGrievanceSection
              sessionToken={sessionToken}
              onViewExistingGrievance={setSelectedGrievance}
            />
          )}
          {activeSection === 'grievances' && (
            <MyGrievancesSection
              grievances={SAMPLE_GRIEVANCES}
              onViewGrievance={setSelectedGrievance}
            />
          )}
          {activeSection === 'track' && (
            <TrackStatusSection
              grievances={SAMPLE_GRIEVANCES}
              initialQuery={trackQuery}
            />
          )}
          {activeSection === 'profile' && (
            <ProfileSection citizen={citizen} onNavigateHome={onNavigateHome} />
          )}
        </main>
      </div>

      <GrievanceDetailModal
        grievance={selectedGrievance}
        onClose={() => setSelectedGrievance(null)}
        onTrack={handleTrackFromDetail}
      />
    </div>
  )
}

export default CitizenDashboard
