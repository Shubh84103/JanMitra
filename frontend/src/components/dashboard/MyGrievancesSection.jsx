import { useState } from 'react'
import { GRIEVANCE_STATUSES } from '../../data/sampleGrievances.js'
import StatusBadge from './StatusBadge.jsx'

const FILTER_OPTIONS = ['All', ...GRIEVANCE_STATUSES]

function MyGrievancesSection({ grievances, onViewGrievance }) {
  const [selectedStatus, setSelectedStatus] = useState('All')

  const filteredGrievances =
    selectedStatus === 'All'
      ? grievances
      : grievances.filter((item) => item.status === selectedStatus)

  return (
    <div className="dash-section">
      <div className="dash-section-header">
        <span className="dash-sample-pill">Sample Data &middot; Read-Only Preview</span>
        <h1 className="dash-page-title">My Grievances</h1>
        <p className="dash-page-subtitle">
          Browse sample grievances, filter by status, and open any item to inspect its details.
        </p>
      </div>

      <div className="dash-panel">
        <div className="dash-filter-bar" role="group" aria-label="Filter grievances by status">
          {FILTER_OPTIONS.map((status) => {
            const isActive = selectedStatus === status
            const count =
              status === 'All'
                ? grievances.length
                : grievances.filter((item) => item.status === status).length
            return (
              <button
                key={status}
                type="button"
                className={`dash-filter-pill${isActive ? ' dash-filter-pill-active' : ''}`}
                onClick={() => setSelectedStatus(status)}
                aria-pressed={isActive}
              >
                {status} <span className="dash-filter-count">{count}</span>
              </button>
            )
          })}
        </div>

        {filteredGrievances.length === 0 ? (
          <div className="dash-empty-state">
            <p>No sample grievances match the selected status.</p>
          </div>
        ) : (
          <div className="dash-table-wrap">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>Grievance ID</th>
                  <th>Title</th>
                  <th>Category</th>
                  <th>Submission Date</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredGrievances.map((item) => (
                  <tr key={item.id}>
                    <td data-label="Grievance ID" className="dash-id-cell">
                      {item.id}
                    </td>
                    <td data-label="Title" className="dash-title-cell">
                      {item.title}
                    </td>
                    <td data-label="Category">{item.category}</td>
                    <td data-label="Submission Date">{item.submittedDate}</td>
                    <td data-label="Status">
                      <StatusBadge status={item.status} />
                    </td>
                    <td data-label="Action">
                      <button
                        type="button"
                        className="dash-table-btn"
                        onClick={() => onViewGrievance(item)}
                      >
                        View Details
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
