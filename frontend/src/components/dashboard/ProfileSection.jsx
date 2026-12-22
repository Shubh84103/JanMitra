import { useLanguage } from '../../i18n/LanguageContext.jsx'
import LanguageSwitcher from '../LanguageSwitcher.jsx'

const DEFAULT_DEMO_PROFILE = {
  fullName: 'Ravi Kumar',
  phone: '9876543210',
  email: 'ravi.kumar@example.com',
  accountType: 'Citizen',
  accountStatus: 'Active',
  backendConnection: 'Prototype Mode',
}

function getStoredCitizenProfile() {
  try {
    const raw = sessionStorage.getItem('janmitra_user')
    const user = raw ? JSON.parse(raw) : null
    return {
      fullName: user?.full_name || user?.fullName || DEFAULT_DEMO_PROFILE.fullName,
      phone: user?.phone || DEFAULT_DEMO_PROFILE.phone,
      email: user?.email || DEFAULT_DEMO_PROFILE.email,
      accountType: DEFAULT_DEMO_PROFILE.accountType,
      accountStatus: user?.status || DEFAULT_DEMO_PROFILE.accountStatus,
      backendConnection: user?.demoMode === false ? 'Connected' : DEFAULT_DEMO_PROFILE.backendConnection,
    }
  } catch {
    return DEFAULT_DEMO_PROFILE
  }
}

function getInitials(name) {
  const parts = String(name || 'RK')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return 'JM'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

function ProfileSection({ onNavigateHome, onLogout }) {
  const { t } = useLanguage()
  const profile = getStoredCitizenProfile()

  const handleLogoutClick = () => {
    const confirmed = window.confirm('Are you sure you want to log out?')
    if (!confirmed) return
    onLogout?.()
  }

  return (
    <div className="dash-section">
      <div className="dash-section-header">
        <span className="dash-sample-pill">{t('dashboard.profile.badge')}</span>
        <h1 className="dash-page-title">{t('dashboard.profile.title')}</h1>
        <p className="dash-page-subtitle">{t('dashboard.profile.subtitle')}</p>
      </div>

      <div className="dash-panel dash-profile-card">
        <div className="dash-profile-header">
          <div className="dash-profile-avatar" aria-hidden="true">
            {getInitials(profile.fullName)}
          </div>
          <div>
            <h2 className="dash-panel-title">{profile.fullName}</h2>
            <p className="dash-panel-subtitle">
              {profile.accountType} &middot; {profile.accountStatus}
            </p>
          </div>
        </div>

        <dl className="dash-detail-grid">
          <div className="dash-detail-item">
            <dt>{t('dashboard.profile.fullName')}</dt>
            <dd>{profile.fullName}</dd>
          </div>
          <div className="dash-detail-item">
            <dt>{t('dashboard.profile.mobileNumber')}</dt>
            <dd>{profile.phone}</dd>
          </div>
          <div className="dash-detail-item">
            <dt>{t('dashboard.profile.emailAddress')}</dt>
            <dd>{profile.email}</dd>
          </div>
          <div className="dash-detail-item">
            <dt>Account Type</dt>
            <dd>{profile.accountType}</dd>
          </div>
          <div className="dash-detail-item">
            <dt>Account Status</dt>
            <dd>{profile.accountStatus}</dd>
          </div>
          <div className="dash-detail-item">
            <dt>{t('dashboard.profile.backendConnection')}</dt>
            <dd>{profile.backendConnection}</dd>
          </div>
        </dl>

        <div className="dash-lang-pref-box">
          <div>
            <h3 className="dash-subheading">{t('dashboard.profile.languagePrefTitle')}</h3>
            <p className="dash-panel-subtitle">{t('dashboard.profile.languagePrefHint')}</p>
          </div>
          <LanguageSwitcher id="profile-language-switcher" showLabel />
        </div>

        <div className="dash-form-actions">
          <button
            type="button"
            className="btn btn-primary btn-action"
            onClick={handleLogoutClick}
          >
            {t('nav.logout')}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-action"
            onClick={onNavigateHome}
          >
            {t('common.backToHome')}
          </button>
        </div>
      </div>
    </div>
  )
}

export default ProfileSection
