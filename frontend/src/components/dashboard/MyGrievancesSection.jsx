import { useState } from 'react'
import { GRIEVANCE_STATUSES } from '../../data/sampleGrievances.js'
import { useLanguage } from '../../i18n/LanguageContext.jsx'
import StatusBadge from './StatusBadge.jsx'

const FILTER_OPTIONS = ['All', ...GRIEVANCE_STATUSES]

function MyGrievancesSection({ grievances, onViewGrievance }) {
  const { t, tCategory, tStatus } = useLanguage()
  const [selectedStatus, setSelectedStatus] = useState('All')

  const filteredGrievances =
    selectedStatus === 'All'
      ? grievances
      : grievances.filter((item) => item.status === selectedStatus)

  return (
    <div className="dash-section">
      <div className="dash-section-header">
        <span className="dash-sample-pill">{t('dashboard.grievances.badge')}</span>
        <h1 className="dash-page-title">{t('dashboard.grievances.title')}</h1>
        <p className="dash-page-subtitle">{t('dashboard.grievances.subtitle')}</p>
      </div>

      <div className="dash-panel">
        <div className="dash-filter-bar" role="group" aria-label={t('dashboard.table.status')}>
          {FILTER_OPTIONS.map((status) => {
            const isActive = selectedStatus === status
            const count =
              status === 'All'
                ? grievances.length
                : grievances.filter((item) => item.status === status).length
            const label = status === 'All' ? t('common.all') : tStatus(status)
            return (
              <button
                key={status}
                type="button"
                className={`dash-filter-pill${isActive ? ' dash-filter-pill-active' : ''}`}
                onClick={() => setSelectedStatus(status)}
                aria-pressed={isActive}
              >
                {label} <span className="dash-filter-count">{count}</span>
              </button>
            )
          })}
        </div>

        {filteredGrievances.length === 0 ? (
          <div className="dash-empty-state">
            <p>{t('dashboard.grievances.emptyFiltered')}</p>
          </div>
        ) : (
          <div className="dash-table-wrap">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>{t('dashboard.table.id')}</th>
                  <th>{t('dashboard.table.title')}</th>
                  <th>{t('dashboard.table.category')}</th>
                  <th>{t('dashboard.table.submissionDate')}</th>
                  <th>{t('dashboard.table.status')}</th>
                  <th>{t('dashboard.table.action')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredGrievances.map((item) => (
                  <tr key={item.id}>
                    <td data-label={t('dashboard.table.id')} className="dash-id-cell">
                      {item.id}
                    </td>
                    <td data-label={t('dashboard.table.title')} className="dash-title-cell">
                      {item.title}
                    </td>
                    <td data-label={t('dashboard.table.category')}>{tCategory(item.category)}</td>
                    <td data-label={t('dashboard.table.submissionDate')}>{item.submittedDate}</td>
                    <td data-label={t('dashboard.table.status')}>
                      <StatusBadge status={item.status} />
                    </td>
                    <td data-label={t('dashboard.table.action')}>
                      <button
                        type="button"
                        className="dash-table-btn"
                        onClick={() => onViewGrievance(item)}
                      >
                        {t('common.viewDetails')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

export default MyGrievancesSection
