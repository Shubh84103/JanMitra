import { SAMPLE_PROFILE_NOTICE } from '../../data/sampleGrievances.js'

function ProfileSection({ onNavigateHome }) {
  return (
    <div className="dash-section">
      <div className="dash-section-header">
        <span className="dash-sample-pill">Prototype Profile &middot; Not Connected</span>
        <h1 className="dash-page-title">Profile</h1>
        <p className="dash-page-subtitle">
          Account information will appear here after backend authentication is integrated.
        </p>
      </div>

      <div className="dash-panel dash-profile-card">
        <div className="dash-profile-header">
          <div className="dash-profile-avatar" aria-hidden="true">
            JM
          </div>
          <div>
            <h2 className="dash-panel-title">{SAMPLE_PROFILE_NOTICE.displayName}</h2>
            <p className="dash-panel-subtitle">{SAMPLE_PROFILE_NOTICE.accountType}</p>
          </div>
        </div>

        <dl className="dash-detail-grid">
          <div className="dash-detail-item">
            <dt>Full Name</dt>
            <dd>Not available in prototype mode</dd>
          </div>
          <div className="dash-detail-item">
            <dt>Email Address</dt>
            <dd>Not available in prototype mode</dd>
          </div>
          <div className="dash-detail-item">
            <dt>Phone Number</dt>
            <dd>Not available in prototype mode</dd>
          </div>
          <div className="dash-detail-item">
            <dt>Backend Connection</dt>
            <dd>Pending integration</dd>
          </div>
        </dl>

        <div className="dash-notice dash-notice-info">
          {SAMPLE_PROFILE_NOTICE.note}
        </div>

        <div className="dash-form-actions">
          <button
            type="button"
            className="btn btn-secondary btn-action"
            onClick={onNavigateHome}
          >
            Back to Home Page
          </button>
        </div>
      </div>
    </div>
  )
}

export default ProfileSection
