import { useEffect, useState } from 'react'
import { GRIEVANCE_STATUSES } from '../../data/sampleGrievances.js'
import { useLanguage } from '../../i18n/LanguageContext.jsx'
import StatusBadge from './StatusBadge.jsx'

function TrackStatusSection({ grievances, initialQuery = '' }) {
  const { t, tCategory, tStatus } = useLanguage()
  const [query, setQuery] = useState(initialQuery)
  const [searchedId, setSearchedId] = useState(initialQuery)
  const [hasError, setHasError] = useState(false)

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery)
      setSearchedId(initialQuery)
      setHasError(false)
    }
  }, [initialQuery])

  const normalizedSearch = searchedId.trim().toLowerCase()
  const matchedGrievance = normalizedSearch
    ? grievances.find((item) => item.id.toLowerCase() === normalizedSearch) || null
    : null

  const currentStepIndex = matchedGrievance
    ? GRIEVANCE_STATUSES.indexOf(matchedGrievance.status)
    : -1

  const handleSubmit = (event) => {
    event.preventDefault()
    const trimmed = query.trim()
    if (!trimmed) {
      setHasError(true)
      setSearchedId('')
      return
    }
    setHasError(false)
    setSearchedId(trimmed)
  }

  const handleQuickSelect = (id) => {
    setQuery(id)
    setSearchedId(id)
    setHasError(false)
  }

  return (
    <div className="dash-section">
      <div className="dash-section-header">
        <span className="dash-sample-pill">{t('dashboard.track.badge')}</span>
        <h1 className="dash-page-title">{t('dashboard.track.title')}</h1>
        <p className="dash-page-subtitle">{t('dashboard.track.subtitle')}</p>
      </div>

      <div className="dash-panel">
        <form className="dash-track-form" onSubmit={handleSubmit} noValidate>
          <div className="dash-track-input-group">
            <label className="auth-label" htmlFor="track-grievance-id">
              {t('dashboard.track.inputLabel')}
            </label>
            <div className="dash-track-row">
              <input
                id="track-grievance-id"
                type="text"
                className={`auth-input${hasError ? ' auth-input-invalid' : ''}`}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  if (hasError) setHasError(false)
                }}
                placeholder={t('dashboard.track.inputPlaceholder')}
                aria-invalid={hasError ? 'true' : 'false'}
                aria-describedby={hasError ? 'track-grievance-error' : undefined}
              />
              <button type="submit" className="btn btn-primary btn-action dash-track-btn">
                {t('dashboard.track.trackBtn')}
              </button>
            </div>
            {hasError && (
              <p id="track-grievance-error" className="auth-error" role="alert">
                {t('validation.trackIdRequired')}
              </p>
            )}
          </div>
        </form>

        <div className="dash-sample-ids">
          <span className="dash-sample-ids-label">{t('dashboard.track.sampleIdsLabel')}</span>
          {grievances.slice(0, 4).map((item) => (
            <button
              key={item.id}
              type="button"
              className="dash-sample-id-chip"
              onClick={() => handleQuickSelect(item.id)}
            >
              {item.id}
            </button>
          ))}
        </div>

        {searchedId && !matchedGrievance && (
          <div className="dash-empty-state" role="status">
            <p>
              {t('dashboard.track.notFoundPrefix')} <strong>{searchedId}</strong>.{' '}
              {t('dashboard.track.notFoundSuffix')}
            </p>
          </div>
        )}

        {matchedGrievance && (
          <div className="dash-track-result">
            <div className="dash-track-result-header">
              <div>
                <p className="dash-track-id">{matchedGrievance.id}</p>
                <h2 className="dash-track-title">{matchedGrievance.title}</h2>
                <p className="dash-track-meta">
                  {tCategory(matchedGrievance.category)} &middot;{' '}
                  {t('dashboard.track.submittedLabel')} {matchedGrievance.submittedDate}
                </p>
              </div>
              <StatusBadge status={matchedGrievance.status} />
            </div>

            <ol className="dash-stepper" aria-label={t('dashboard.track.stagesLabel')}>
              {GRIEVANCE_STATUSES.map((stage, index) => {
                const isDone = index <= currentStepIndex
                const isCurrent = index === currentStepIndex
                return (
                  <li
                    key={stage}
                    className={`dash-step${isDone ? ' dash-step-done' : ''}${isCurrent ? ' dash-step-current' : ''}`}
                  >
                    <span className="dash-step-dot" aria-hidden="true">
                      {index + 1}
                    </span>
                    <span className="dash-step-label">{tStatus(stage)}</span>
                  </li>
                )
              })}
            </ol>

            <div className="dash-timeline-wrap">
              <h3 className="dash-subheading">{t('dashboard.track.updatesTitle')}</h3>
              <ul className="dash-timeline">
                {matchedGrievance.updates.map((update, idx) => (
                  <li key={`${update.date}-${idx}`} className="dash-timeline-item">
                    <span className="dash-timeline-dot" aria-hidden="true" />
                    <div className="dash-timeline-content">
                      <p className="dash-timeline-header">
                        <strong>{tStatus(update.status)}</strong>
                        <span className="dash-timeline-date">{update.date}</span>
                      </p>
                      <p className="dash-timeline-note">{update.note}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default TrackStatusSection
