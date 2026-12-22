import StatusBadge from './StatusBadge.jsx'

function DashboardOverview({ grievances, onSelectSection, onViewGrievance }) {
  const totalCount = grievances.length
  const submittedCount = grievances.filter((item) => item.status === 'Submitted').length
  const pendingCount = grievances.filter((item) => item.status === 'Pending').length
  const inProgressCount = grievances.filter((item) => item.status === 'In Progress').length
  const resolvedCount = grievances.filter((item) => item.status === 'Resolved').length

  const recentGrievances = [...grievances]
    .sort((a, b) => b.submittedDate.localeCompare(a.submittedDate))
    .slice(0, 4)

  const summaryCards = [
    { label: 'Total Grievances', value: totalCount, meta: 'Sample records loaded', accent: 'primary' },
    {
      label: 'Pending',
      value: pendingCount,
      meta: submittedCount > 0 ? `${submittedCount} also in Submitted` : 'Awaiting review',
      accent: 'yellow',
    },
    { label: 'In Progress', value: inProgressCount, meta: 'Currently being addressed', accent: 'primary' },
    { label: 'Resolved', value: resolvedCount, meta: 'Completed sample cases', accent: 'dark' },
  ]

  return (
    <div className="dash-section">
      <div className="dash-welcome-card">
        <div className="dash-welcome-content">
          <span className="dash-sample-pill">Frontend Prototype &middot; Sample Data</span>
          <h1 className="dash-page-title">Welcome to the Citizen Dashboard</h1>
          <p className="dash-page-subtitle">
            Submit civic grievances, review sample records, and preview status tracking.
            Backend storage and live authentication will be connected in a later step.
          </p>
        </div>
        <div className="dash-welcome-actions">
          <button
            type="button"
            className="btn btn-primary btn-action"
            onClick={() => onSelectSection('submit')}
          >
            Submit Grievance
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-action"
            onClick={() => onSelectSection('track')}
          >
            Track Status
          </button>
        </div>
      </div>

      <div className="dash-stats-grid" aria-label="Grievance summary counts">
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
            <h2 className="dash-panel-title">Recent Grievances</h2>
            <p className="dash-panel-subtitle">
              Displaying latest sample grievances for preview only.
            </p>
          </div>
          <button
            type="button"
            className="dash-link-btn"
            onClick={() => onSelectSection('grievances')}
          >
            View All ({totalCount}) &rarr;
          </button>
        </div>

        <div className="dash-table-wrap">
          <table className="dash-table">
            <thead>
              <tr>
                <th>Grievance ID</th>
                <th>Title</th>
                <th>Category</th>
                <th>Date</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {recentGrievances.map((item) => (
                <tr key={item.id}>
                  <td data-label="Grievance ID" className="dash-id-cell">
                    {item.id}
                  </td>
                  <td data-label="Title" className="dash-title-cell">
                    {item.title}
                  </td>
                  <td data-label="Category">{item.category}</td>
                  <td data-label="Date">{item.submittedDate}</td>
                  <td data-label="Status">
                    <StatusBadge status={item.status} />
                  </td>
                  <td data-label="Action">
                    <button
                      type="button"
                      className="dash-table-btn"
                      onClick={() => onViewGrievance(item)}
                    >
                      Details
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
