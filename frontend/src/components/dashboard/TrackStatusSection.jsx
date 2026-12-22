import { useEffect, useState } from 'react'
import { useLanguage } from '../../i18n/LanguageContext.jsx'
import { trackGrievanceRecord } from '../../utils/grievanceApi.js'
import BeforeAfterComparison from './BeforeAfterComparison.jsx'
import StatusBadge from './StatusBadge.jsx'

const TRACKING_WORKFLOW_STEPS = [
  'Submitted',
  'Under Review',
  'Assigned',
  'In Progress',
  'Resolved',
]

function TrackStatusSection({ grievances, initialQuery = '' }) {
  const { t, tCategory, tStatus } = useLanguage()
  const [query, setQuery] = useState(initialQuery)
  const [searchedId, setSearchedId] = useState(initialQuery)
  const [hasError, setHasError] = useState(false)
  const [isSearching, setIsSearching] = useState(false)
  const [fetchedGrievance, setFetchedGrievance] = useState(null)

  const performTrack = async (trackingId) => {
    const trimmed = String(trackingId || '').trim()
    if (!trimmed) return

    setSearchedId(trimmed)
    setHasError(false)
    setIsSearching(true)

    const res = await trackGrievanceRecord(trimmed)
    setIsSearching(false)

    if (res.ok && res.grievance) {
      setFetchedGrievance(res.grievance)
      return
    }

    const localMatch =
      grievances.find((item) => item.id.toLowerCase() === trimmed.toLowerCase()) || null
    setFetchedGrievance(localMatch)
  }

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery)
      performTrack(initialQuery)
    }
  }, [initialQuery])

  const normalizedSearch = searchedId.trim().toLowerCase()
  const matchedGrievance =
    fetchedGrievance ||
    (normalizedSearch
      ? grievances.find((item) => item.id.toLowerCase() === normalizedSearch) || null
      : null)

  const currentStepIndex = matchedGrievance
    ? TRACKING_WORKFLOW_STEPS.indexOf(matchedGrievance.status)
    : -1

  const handleSubmit = (event) => {
    event.preventDefault()
    const trimmed = query.trim()
    if (!trimmed) {
      setHasError(true)
      setSearchedId('')
      setFetchedGrievance(null)
      return
    }
    performTrack(trimmed)
  }

  const handleQuickSelect = (id) => {
    setQuery(id)
    performTrack(id)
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
              <button
                type="submit"
                className="btn btn-primary btn-action dash-track-btn"
                disabled={isSearching}
              >
                {isSearching ? 'Searching...' : t('dashboard.track.trackBtn')}
              </button>
            </div>
            {hasError && (
              <p id="track-grievance-error" className="auth-error" role="alert">
                {t('validation.trackIdRequired')}
              </p>
            )}
          </div>
        </form>

        {grievances.length > 0 && (
          <div className="dash-sample-ids">
            <span className="dash-sample-ids-label">Your Tracking IDs:</span>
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
        )}

        {searchedId && !isSearching && !matchedGrievance && (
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

            {matchedGrievance.description && (
              <p className="dash-detail-copy">{matchedGrievance.description}</p>
            )}

            <BeforeAfterComparison grievance={matchedGrievance} />

            {matchedGrievance.status !== 'Rejected' && (
              <ol className="dash-stepper" aria-label={t('dashboard.track.stepperLabel')}>
                {TRACKING_WORKFLOW_STEPS.map((step, index) => {
                  const isCompleted = index <= currentStepIndex
                  const isCurrent = index === currentStepIndex
                  return (
                    <li
                      key={step}
                      className={`dash-step${isCompleted ? ' dash-step-done' : ''}${isCurrent ? ' dash-step-current' : ''}`}
                    >
                      <span className="dash-step-dot" aria-hidden="true">
                        {isCompleted ? '✓' : index + 1}
                      </span>
                      <span className="dash-step-label">{tStatus(step)}</span>
                    </li>
                  )
                })}
              </ol>
            )}

            <div className="dash-timeline">
              <h3 className="dash-subheading">{t('dashboard.track.historyTitle')}</h3>
              <ul className="dash-timeline-list">
                {matchedGrievance.updates.map((entry, idx) => (
                  <li key={`${entry.date}-${entry.status}-${idx}`} className="dash-timeline-item">
                    <div className="dash-timeline-meta">
                      <span className="dash-timeline-date">{entry.date}</span>
                      <StatusBadge status={entry.status} />
                    </div>
                    <p className="dash-timeline-note">{entry.note}</p>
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
