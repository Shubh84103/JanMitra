import { useEffect, useRef } from 'react'
import StatusBadge from './StatusBadge.jsx'

function GrievanceDetailModal({ grievance, onClose, onTrack }) {
  const closeButtonRef = useRef(null)

  useEffect(() => {
    closeButtonRef.current?.focus()

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  if (!grievance) return null

  return (
    <div
      className="dash-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        className="dash-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="grievance-detail-title"
      >
        <div className="dash-modal-header">
          <div>
            <p className="dash-track-id">{grievance.id} &middot; Sample Record</p>
            <h2 id="grievance-detail-title" className="dash-modal-title">
              {grievance.title}
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="dash-modal-close"
            onClick={onClose}
            aria-label="Close grievance details"
          >
            &times;
          </button>
        </div>

        <div className="dash-modal-body">
          <div className="dash-modal-status-row">
            <StatusBadge status={grievance.status} />
            <span className="dash-track-meta">
              {grievance.category} &middot; Submitted {grievance.submittedDate}
            </span>
          </div>

          <div className="dash-modal-block">
            <h3 className="dash-subheading">Description</h3>
            <p className="dash-detail-copy">{grievance.description}</p>
          </div>

          <dl className="dash-detail-grid">
            <div className="dash-detail-item">
              <dt>State</dt>
              <dd>{grievance.state}</dd>
            </div>
            <div className="dash-detail-item">
              <dt>District</dt>
              <dd>{grievance.district}</dd>
            </div>
            <div className="dash-detail-item">
              <dt>City / Town</dt>
              <dd>{grievance.city}</dd>
            </div>
            <div className="dash-detail-item">
              <dt>Address</dt>
              <dd>{grievance.address}</dd>
            </div>
          </dl>

          <div className="dash-modal-block">
            <h3 className="dash-subheading">Progress Updates (Sample)</h3>
            <ul className="dash-timeline">
              {grievance.updates.map((update, idx) => (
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

        <div className="dash-modal-footer">
          <button
            type="button"
            className="btn btn-primary btn-action"
            onClick={() => onTrack(grievance.id)}
          >
            Open in Track Status
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-action"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}

export default GrievanceDetailModal
