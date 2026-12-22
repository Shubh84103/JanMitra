import { useEffect, useState } from 'react'
import { GRIEVANCE_STATUSES } from '../../data/sampleGrievances.js'
import StatusBadge from './StatusBadge.jsx'

function TrackStatusSection({ grievances, initialQuery = '' }) {
  const [query, setQuery] = useState(initialQuery)
  const [searchedId, setSearchedId] = useState(initialQuery)
  const [error, setError] = useState('')

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery)
      setSearchedId(initialQuery)
      setError('')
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
      setError('Please enter a Grievance ID to search.')
      setSearchedId('')
      return
    }
    setError('')
    setSearchedId(trimmed)
  }

  const handleQuickSelect = (id) => {
    setQuery(id)
    setSearchedId(id)
    setError('')
  }

  return (
    <div className="dash-section">
      <div className="dash-section-header">
        <span className="dash-sample-pill">Sample Data &middot; Local Lookup Only</span>
        <h1 className="dash-page-title">Track Status</h1>
        <p className="dash-page-subtitle">
          Enter a grievance ID to view its current status and sample progress timeline.
        </p>
      </div>

      <div className="dash-panel">
        <form className="dash-track-form" onSubmit={handleSubmit} noValidate>
          <div className="dash-track-input-group">
            <label className="auth-label" htmlFor="track-grievance-id">
              Grievance ID
            </label>
            <div className="dash-track-row">
              <input
                id="track-grievance-id"
                type="text"
                className={`auth-input${error ? ' auth-input-invalid' : ''}`}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  if (error) setError('')
                }}
                placeholder="Enter Grievance ID (e.g. JM-2026-1001)"
                aria-invalid={error ? 'true' : 'false'}
                aria-describedby={error ? 'track-grievance-error' : undefined}
              />
              <button type="submit" className="btn btn-primary btn-action dash-track-btn">
                Track
              </button>
            </div>
            {error && (
              <p id="track-grievance-error" className="auth-error" role="alert">
                {error}
              </p>
            )}
          </div>
        </form>

        <div className="dash-sample-ids">
          <span className="dash-sample-ids-label">Sample IDs:</span>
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
              No sample grievance found for ID <strong>{searchedId}</strong>. Check the ID
              and try one of the sample records listed above.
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
                  {matchedGrievance.category} &middot; Submitted {matchedGrievance.submittedDate}
                </p>
              </div>
              <StatusBadge status={matchedGrievance.status} />
            </div>

            <ol className="dash-stepper" aria-label="Grievance progress stages">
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
                    <span className="dash-step-label">{stage}</span>
                  </li>
                )
              })}
            </ol>

            <div className="dash-timeline-wrap">
              <h3 className="dash-subheading">Progress Updates (Sample)</h3>
              <ul className="dash-timeline">
                {matchedGrievance.updates.map((update, idx) => (
                  <li key={`${update.date}-${idx}`} className="dash-timeline-item">
                    <span className="dash-timeline-dot" aria-hidden="true" />
                    <div className="dash-timeline-content">
                      <p className="dash-timeline-header">
                        <strong>{update.status}</strong>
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
