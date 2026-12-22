import { useEffect, useRef } from 'react'
import { useLanguage } from '../../i18n/LanguageContext.jsx'
import BeforeAfterComparison from './BeforeAfterComparison.jsx'
import StatusBadge from './StatusBadge.jsx'

function GrievanceDetailModal({ grievance, onClose, onTrack }) {
  const { t, tCategory, tStatus } = useLanguage()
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
            <p className="dash-track-id">
              {grievance.id} &middot; {t('dashboard.modal.sampleRecord')}
            </p>
            <h2 id="grievance-detail-title" className="dash-modal-title">
              {grievance.title}
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="dash-modal-close"
            onClick={onClose}
            aria-label={t('dashboard.modal.closeAria')}
          >
            &times;
          </button>
        </div>

        <div className="dash-modal-body">
          <div className="dash-modal-status-row">
            <StatusBadge status={grievance.status} />
            <span className="dash-track-meta">
              {tCategory(grievance.category)} &middot; {t('dashboard.track.submittedLabel')}{' '}
              {grievance.submittedDate}
            </span>
          </div>

          <div className="dash-modal-block">
            <h3 className="dash-subheading">{t('dashboard.modal.description')}</h3>
            <p className="dash-detail-copy">{grievance.description}</p>
          </div>

          <BeforeAfterComparison grievance={grievance} />

          <dl className="dash-detail-grid">
            <div className="dash-detail-item">
              <dt>{t('dashboard.submit.stateLabel')}</dt>
              <dd>{grievance.state}</dd>
            </div>
            <div className="dash-detail-item">
              <dt>{t('dashboard.submit.districtLabel')}</dt>
              <dd>{grievance.district}</dd>
            </div>
            <div className="dash-detail-item">
              <dt>{t('dashboard.submit.cityLabel')}</dt>
              <dd>{grievance.city}</dd>
            </div>
            <div className="dash-detail-item">
              <dt>{t('dashboard.submit.addressLabel')}</dt>
              <dd>{grievance.address}</dd>
            </div>
          </dl>

          <div className="dash-modal-block">
            <h3 className="dash-subheading">{t('dashboard.track.updatesTitle')}</h3>
            <ul className="dash-timeline">
              {grievance.updates.map((update, idx) => (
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

        <div className="dash-modal-footer">
          <button
            type="button"
            className="btn btn-primary btn-action"
            onClick={() => onTrack(grievance.id)}
          >
            {t('dashboard.modal.openInTrack')}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-action"
            onClick={onClose}
          >
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  )
}

export default GrievanceDetailModal
