import { useLanguage } from '../../i18n/LanguageContext.jsx'
import LanguageSwitcher from '../LanguageSwitcher.jsx'

function ProfileSection({ onNavigateHome }) {
  const { t } = useLanguage()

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
            JM
          </div>
          <div>
            <h2 className="dash-panel-title">{t('dashboard.profile.displayName')}</h2>
            <p className="dash-panel-subtitle">{t('dashboard.profile.accountType')}</p>
          </div>
        </div>

        <dl className="dash-detail-grid">
          <div className="dash-detail-item">
            <dt>{t('dashboard.profile.fullName')}</dt>
            <dd>{t('dashboard.profile.notAvailable')}</dd>
          </div>
          <div className="dash-detail-item">
            <dt>{t('dashboard.profile.mobileNumber')}</dt>
            <dd>{t('dashboard.profile.notAvailable')}</dd>
          </div>
          <div className="dash-detail-item">
            <dt>{t('dashboard.profile.emailAddress')}</dt>
            <dd>{t('dashboard.profile.notAvailable')}</dd>
          </div>
          <div className="dash-detail-item">
            <dt>{t('dashboard.profile.backendConnection')}</dt>
            <dd>{t('dashboard.profile.pendingIntegration')}</dd>
          </div>
        </dl>

        <div className="dash-lang-pref-box">
          <div>
            <h3 className="dash-subheading">{t('dashboard.profile.languagePrefTitle')}</h3>
            <p className="dash-panel-subtitle">{t('dashboard.profile.languagePrefHint')}</p>
          </div>
          <LanguageSwitcher id="profile-language-switcher" showLabel />
        </div>

        <div className="dash-notice dash-notice-info">
          {t('dashboard.profile.note')}
        </div>

        <div className="dash-form-actions">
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
