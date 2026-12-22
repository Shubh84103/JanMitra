import { useLanguage } from '../../i18n/LanguageContext.jsx'
import StatusBadge from './StatusBadge.jsx'

function DashboardOverview({ grievances, onSelectSection, onViewGrievance }) {
  const { t, tCategory } = useLanguage()

  const totalCount = grievances.length
  const submittedCount = grievances.filter((item) => item.status === 'Submitted').length
  const pendingCount = grievances.filter((item) => item.status === 'Pending').length
  const inProgressCount = grievances.filter((item) => item.status === 'In Progress').length
  const resolvedCount = grievances.filter((item) => item.status === 'Resolved').length

  const recentGrievances = [...grievances]
    .sort((a, b) => b.submittedDate.localeCompare(a.submittedDate))
    .slice(0, 4)

  const summaryCards = [
    {
      label: t('dashboard.overview.totalLabel'),
      value: totalCount,
      meta: t('dashboard.overview.totalMeta'),
      accent: 'primary',
    },
    {
      label: t('dashboard.overview.pendingLabel'),
      value: pendingCount,
      meta:
        submittedCount > 0
          ? t('dashboard.overview.pendingMetaWithSubmitted', { count: submittedCount })
          : t('dashboard.overview.pendingMeta'),
      accent: 'yellow',
    },
    {
      label: t('dashboard.overview.inProgressLabel'),
      value: inProgressCount,
      meta: t('dashboard.overview.inProgressMeta'),
      accent: 'primary',
    },
    {
      label: t('dashboard.overview.resolvedLabel'),
      value: resolvedCount,
      meta: t('dashboard.overview.resolvedMeta'),
      accent: 'dark',
    },
  ]

  return (
    <div className="dash-section">
      <div className="dash-welcome-card">
        <div className="dash-welcome-content">
          <span className="dash-sample-pill">{t('common.prototypeSample')}</span>
          <h1 className="dash-page-title">{t('dashboard.overview.title')}</h1>
          <p className="dash-page-subtitle">{t('dashboard.overview.subtitle')}</p>
        </div>
        <div className="dash-welcome-actions">
          <button
            type="button"
            className="btn btn-primary btn-action"
            onClick={() => onSelectSection('submit')}
          >
            {t('nav.submitGrievance')}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-action"
            onClick={() => onSelectSection('track')}
          >
            {t('nav.trackStatus')}
          </button>
        </div>
      </div>

      <div className="dash-stats-grid" aria-label={t('nav.overview')}>
        {summaryCards.map((card) => (
          <div key={card.label} className={`dash-stat-card dash-stat-${card.accent}`}>
            <p className="dash-stat-label">{card.label}</p>
            <p className="dash-stat-value">{card.value}</p>
            <p className="dash-stat-meta">{card.meta}</p>
          </div>
        ))}
      </div>

      <div className="dash-panel">
        <div className="dash-panel-header">
          <div>
            <h2 className="dash-panel-title">{t('dashboard.overview.recentTitle')}</h2>
            <p className="dash-panel-subtitle">{t('dashboard.overview.recentSubtitle')}</p>
          </div>
          <button
            type="button"
            className="dash-link-btn"
            onClick={() => onSelectSection('grievances')}
          >
            {t('dashboard.overview.viewAll', { count: totalCount })} &rarr;
          </button>
        </div>

        <div className="dash-table-wrap">
          <table className="dash-table">
            <thead>
              <tr>
                <th>{t('dashboard.table.id')}</th>
                <th>{t('dashboard.table.title')}</th>
                <th>{t('dashboard.table.category')}</th>
                <th>{t('dashboard.table.date')}</th>
                <th>{t('dashboard.table.status')}</th>
                <th>{t('dashboard.table.action')}</th>
              </tr>
            </thead>
            <tbody>
              {recentGrievances.map((item) => (
                <tr key={item.id}>
                  <td data-label={t('dashboard.table.id')} className="dash-id-cell">
                    {item.id}
                  </td>
                  <td data-label={t('dashboard.table.title')} className="dash-title-cell">
                    {item.title}
                  </td>
                  <td data-label={t('dashboard.table.category')}>{tCategory(item.category)}</td>
                  <td data-label={t('dashboard.table.date')}>{item.submittedDate}</td>
                  <td data-label={t('dashboard.table.status')}>
                    <StatusBadge status={item.status} />
                  </td>
                  <td data-label={t('dashboard.table.action')}>
                    <button
                      type="button"
                      className="dash-table-btn"
                      onClick={() => onViewGrievance(item)}
                    >
                      {t('common.details')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

export default DashboardOverview
