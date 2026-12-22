import './Auth.css'

const AUTH_TABS = [
  { key: 'citizen-login', label: 'Citizen Login' },
  { key: 'citizen-register', label: 'Citizen Register' },
  { key: 'official-login', label: 'Official Login' },
]

function AuthLayout({
  activeView,
  onNavigate,
  badge,
  title,
  subtitle,
  variant = 'citizen',
  children,
  footerLinks,
}) {
  const isOfficial = variant === 'official'

  return (
    <section className="auth-section" aria-labelledby="auth-page-title">
      <div className="auth-container">
        <button
          type="button"
          className="auth-back-link"
          onClick={() => onNavigate('home')}
        >
          <span aria-hidden="true">&larr;</span> Back to Home
        </button>

        <div className={`auth-card${isOfficial ? ' auth-card-official' : ''}`}>
          <div className="auth-tabs" role="tablist" aria-label="Authentication Options">
            {AUTH_TABS.map((tab) => {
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
              Authentication UI preview — backend sign-in API is not connected yet.
            </p>
          </div>

          {footerLinks && <div className="auth-card-footer">{footerLinks}</div>}
        </div>
      </div>
    </section>
  )
}

export default AuthLayout
