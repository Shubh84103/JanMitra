import { useCallback, useEffect, useState } from 'react'
import {
  clearOfficialSession,
  fetchOfficialComplaints,
  getOfficialSession,
  logoutOfficialPortal,
  updateOfficialComplaintStatus,
} from '../../utils/authApi.js'
import StatusBadge from './StatusBadge.jsx'
import WorkersStaffPanel from './WorkersStaffPanel.jsx'
import './CitizenDashboard.css'
import './OfficialDashboard.css'

const FILTER_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'resolved', label: 'Resolved' },
]

function StatCardIcon({ kind }) {
  const props = {
    width: 20,
    height: 20,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
  }

  switch (kind) {
    case 'submitted':
      return (
        <svg {...props}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      )
    case 'assigned':
      return (
        <svg {...props}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="8.5" cy="7" r="4" />
          <polyline points="17 11 19 13 23 9" />
        </svg>
      )
    case 'in_progress':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
      )
    case 'resolved':
      return (
        <svg {...props}>
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
          <polyline points="22 4 12 14.01 9 11.01" />
        </svg>
      )
    default:
      return null
  }
}

function compressImageToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const maxWidth = 900
        const scale = img.width > maxWidth ? maxWidth / img.width : 1
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(img.width * scale)
        canvas.height = Math.round(img.height * scale)
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.72))
      }
      img.onerror = () => reject(new Error('Invalid image file'))
      img.src = String(reader.result || '')
    }
    reader.onerror = () => reject(new Error('Failed to read image file'))
    reader.readAsDataURL(file)
  })
}

function OfficialDashboard({ onNavigateHome, onOpenReviewPortal, onLogout }) {
  const session = getOfficialSession()
  const official = session?.user
  const token = session?.access_token

  const [complaints, setComplaints] = useState([])
  const [statistics, setStatistics] = useState({
    total: 0,
    submitted: 0,
    assigned: 0,
    in_progress: 0,
    resolved: 0,
    rejected: 0,
    pending: 0,
    resolution_rate: 0,
  })
  const [statusFilter, setStatusFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')
  const [selectedComplaint, setSelectedComplaint] = useState(null)
  const [activeSection, setActiveSection] = useState('overview')

  const [nextStatus, setNextStatus] = useState('in_progress')
  const [remarks, setRemarks] = useState('')
  const [resolutionDescription, setResolutionDescription] = useState('')
  const [actionTaken, setActionTaken] = useState('')
  const [afterPhotoUrl, setAfterPhotoUrl] = useState('')
  const [updating, setUpdating] = useState(false)
  const [updateError, setUpdateError] = useState('')
  const [updateSuccess, setUpdateSuccess] = useState('')

  const loadComplaints = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setErrorMessage('')

    const result = await fetchOfficialComplaints(token, statusFilter)
    setLoading(false)

    if (!result.ok) {
      if (result.status === 401 || result.status === 403) {
        clearOfficialSession()
        onLogout()
        return
      }
      setErrorMessage(result.message || 'Failed to load department grievances.')
      return
    }

    const payload = result.data?.data || {}
    const list = payload.complaints || []
    setComplaints(list)
    if (payload.statistics) {
      setStatistics(payload.statistics)
    }

    setSelectedComplaint((prev) => {
      if (!prev) return null
      return list.find((item) => item.id === prev.id) || null
    })
  }, [token, statusFilter, onLogout])

  useEffect(() => {
    loadComplaints()
  }, [loadComplaints])

  const openComplaintModal = (complaint) => {
    setSelectedComplaint(complaint)
    setNextStatus(
      complaint.status === 'submitted' || complaint.status === 'classified'
        ? 'in_progress'
        : complaint.status === 'resolved'
          ? 'closed'
          : 'resolved'
    )
    setRemarks('')
    setResolutionDescription(complaint.resolution?.resolution_description || '')
    setActionTaken(complaint.resolution?.action_taken || '')
    setAfterPhotoUrl(complaint.resolution?.after_photo_url || '')
    setUpdateError('')
    setUpdateSuccess('')
  }

  const handleCardClick = (statusKey) => {
    setStatusFilter((prev) => (prev === statusKey ? '' : statusKey))
  }

  const handlePhotoFileChange = async (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const dataUrl = await compressImageToDataUrl(file)
      setAfterPhotoUrl(dataUrl)
      setUpdateError('')
    } catch {
      setUpdateError('Could not process the selected image file.')
    }
  }

  const handleUpdateProgress = async (event) => {
    event.preventDefault()
    if (!selectedComplaint || !token) return

    if (nextStatus === 'resolved' && !resolutionDescription.trim()) {
      setUpdateError(
        'Resolution description is required when marking a grievance as resolved.'
      )
      return
    }

    setUpdating(true)
    setUpdateError('')
    setUpdateSuccess('')

    try {
      const result = await updateOfficialComplaintStatus(token, selectedComplaint.id, {
        status: nextStatus,
        remarks: remarks.trim() || undefined,
        resolution_description:
          nextStatus === 'resolved' ? resolutionDescription.trim() : undefined,
        action_taken: nextStatus === 'resolved' ? actionTaken.trim() || undefined : undefined,
        after_photo_url:
          nextStatus === 'resolved' ? afterPhotoUrl.trim() || undefined : undefined,
      })

      if (!result.ok) {
        setUpdateError(result.message || 'Failed to update grievance progress.')
        return
      }

      setUpdateSuccess('Grievance updated and dashboard statistics refreshed.')
      setRemarks('')
      await loadComplaints()
    } catch {
      setUpdateError('Unexpected error while updating grievance.')
    } finally {
      setUpdating(false)
    }
  }

  const handleLogoutClick = async () => {
    if (token) {
      await logoutOfficialPortal(token)
    }
    clearOfficialSession()
    onLogout()
  }

  const statCards = [
    {
      key: 'submitted',
      title: 'Total Submitted Grievances',
      count: statistics.submitted,
      accent: '#b45309',
      bg: '#fef3c7',
    },
    {
      key: 'assigned',
      title: 'Assigned Grievances',
      count: statistics.assigned,
      accent: '#6d28d9',
      bg: '#ede9fe',
    },
    {
      key: 'in_progress',
      title: 'In Progress Grievances',
      count: statistics.in_progress,
      accent: '#0369a1',
      bg: '#e0f2fe',
    },
    {
      key: 'resolved',
      title: 'Resolved Grievances',
      count: statistics.resolved,
      accent: '#1b5e20',
      bg: '#e8f5e9',
    },
  ]

  const maxChartCount = Math.max(
    1,
    statistics.submitted,
    statistics.assigned,
    statistics.in_progress,
    statistics.resolved
  )

  return (
    <div className="dash-shell">
      <header className="dash-topbar">
        <div className="dash-topbar-left">
          <button type="button" className="nav-brand nav-brand-btn" onClick={onNavigateHome}>
            <span className="brand-mark" aria-hidden="true">JM</span>
            <span className="brand-name">JanMitra</span>
          </button>
          <span className="dash-portal-tag">Official Dashboard</span>
          {official?.department && (
            <span className="dash-mode-badge">{official.department}</span>
          )}
        </div>

        <div className="dash-topbar-right">
          {onOpenReviewPortal && (
            <button type="button" className="dash-home-link" onClick={onOpenReviewPortal}>
              AI Review Queue
            </button>
          )}
          <span style={{ fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
            {official?.name} ({official?.uid})
          </span>
          <button type="button" className="dash-home-link" onClick={handleLogoutClick}>
            Logout
          </button>
        </div>
      </header>

      {activeSection === 'workers' ? (
        <WorkersStaffPanel
          official={official}
          token={token}
          onBack={() => setActiveSection('overview')}
          onUnauthorized={onLogout}
        />
      ) : (
      <main className="off-dash-main">
        <section className="dash-card off-header-card">
          <div>
            <h1 className="off-header-title">
              Welcome, {official?.name || 'Government Official'}
            </h1>
            <p className="off-header-meta">
              {official?.designation} · {official?.department}
              {official?.assigned_area ? ` · ${official.assigned_area}` : ''}
            </p>
          </div>
          <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
            Click any statistic card below to filter the grievance queue.
          </div>
        </section>

        {errorMessage && (
          <div className="auth-status auth-status-error" role="alert">
            {errorMessage}
          </div>
        )}

        <section className="off-stats-grid" aria-label="Grievance status statistics">
          {statCards.map((card) => {
            const isActive = statusFilter === card.key
            return (
              <button
                key={card.key}
                type="button"
                className={`off-stat-card${isActive ? ' off-stat-card-active' : ''}`}
                style={{ '--stat-accent': card.accent, '--stat-bg': card.bg }}
                onClick={() => handleCardClick(card.key)}
                aria-pressed={isActive}
              >
                <div className="off-stat-top">
                  <span className="off-stat-icon">
                    <StatCardIcon kind={card.key} />
                  </span>
                  <span className="off-stat-count">{card.count}</span>
                </div>
                <span className="off-stat-label">{card.title}</span>
                <span className="off-stat-hint">
                  {isActive ? 'Showing filtered · Click to reset' : 'Click to filter'}
                </span>
              </button>
            )
          })}
        </section>

        <section className="off-analytics-grid" aria-label="Grievance Status Overview">
          <div className="dash-card">
            <h2 className="off-section-title">Grievance Status Overview</h2>
            <div className="off-bar-chart">
              {statCards.map((bar) => {
                const widthPct = Math.round((bar.count / maxChartCount) * 100)
                return (
                  <div key={bar.key} className="off-bar-row">
                    <span className="off-bar-label">
                      {bar.key === 'in_progress'
                        ? 'In Progress'
                        : bar.key.charAt(0).toUpperCase() + bar.key.slice(1)}
                    </span>
                    <div className="off-bar-track" aria-hidden="true">
                      <div
                        className="off-bar-fill"
                        style={{
                          width: `${bar.count > 0 ? Math.max(widthPct, 6) : 0}%`,
                          backgroundColor: bar.accent,
                        }}
                      />
                    </div>
                    <span className="off-bar-value">{bar.count}</span>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="dash-card off-summary-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <h2 className="off-section-title" style={{ marginBottom: 0 }}>
                Department Performance
              </h2>
              <button
                type="button"
                className="btn btn-primary off-workers-btn"
                onClick={() => setActiveSection('workers')}
              >
                Workers &amp; Staff
              </button>
            </div>
            <div className="off-summary-metric">
              <span className="off-summary-metric-label">Total Grievances</span>
              <span className="off-summary-metric-val">{statistics.total}</span>
            </div>
            <div className="off-summary-metric">
              <span className="off-summary-metric-label">Resolved vs Pending</span>
              <span className="off-summary-metric-val">
                {statistics.resolved} / {statistics.pending}
              </span>
            </div>
            <div className="off-summary-metric" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="off-summary-metric-label">Resolution Percentage</span>
                <span className="off-summary-metric-val">{statistics.resolution_rate}%</span>
              </div>
              <div className="off-progress-track" aria-hidden="true">
                <div
                  className="off-progress-fill"
                  style={{ width: `${statistics.resolution_rate}%` }}
                />
              </div>
            </div>
          </div>
        </section>

        <section className="dash-card">
          <div className="off-table-head">
            <div>
              <h2 className="off-section-title" style={{ marginBottom: '0.2rem' }}>
                Recent Grievances ({complaints.length})
              </h2>
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                Department queue for {official?.department}
              </p>
            </div>

            <div className="off-filter-pills" role="group" aria-label="Filter grievances by status">
              {FILTER_OPTIONS.map((opt) => {
                const isActive = statusFilter === opt.value
                return (
                  <button
                    key={opt.value || 'all'}
                    type="button"
                    className={`off-filter-pill${isActive ? ' off-filter-pill-active' : ''}`}
                    onClick={() => setStatusFilter(opt.value)}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>

          {loading ? (
            <p style={{ color: 'var(--color-text-secondary)' }}>Loading department grievances...</p>
          ) : complaints.length === 0 ? (
            <div
              style={{
                padding: '2rem 1rem',
                textAlign: 'center',
                color: 'var(--color-text-secondary)',
                background: 'var(--color-surface-soft)',
                borderRadius: '0.6rem',
                border: '1px dashed var(--color-border-strong)',
              }}
            >
              No grievances found for {official?.department}
              {statusFilter ? ` with status "${statusFilter.replace('_', ' ')}"` : ''}.
            </div>
          ) : (
            <div className="off-table-wrap">
              <table className="off-table">
                <thead>
                  <tr>
                    <th>Grievance ID</th>
                    <th>Grievance Title</th>
                    <th>Category</th>
                    <th>Citizen Name</th>
                    <th>Submission Date</th>
                    <th>Status</th>
                    <th>Priority</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {complaints.map((item) => {
                    const priority = String(item.priority || 'medium').toLowerCase()
                    return (
                      <tr key={item.id} onClick={() => openComplaintModal(item)}>
                        <td style={{ fontWeight: 700, color: 'var(--color-primary-dark)', whiteSpace: 'nowrap' }}>
                          {item.tracking_id}
                        </td>
                        <td style={{ fontWeight: 600 }}>{item.title}</td>
                        <td>{item.category || item.department_name}</td>
                        <td>{item.citizen_name || 'Citizen'}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {new Date(item.created_at).toLocaleDateString()}
                        </td>
                        <td>
                          <StatusBadge status={item.status} />
                        </td>
                        <td>
                          <span className={`off-priority-pill off-priority-${priority}`}>
                            {priority}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="off-view-btn"
                            onClick={(e) => {
                              e.stopPropagation()
                              openComplaintModal(item)
                            }}
                          >
                            View Details
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
      )}

      {selectedComplaint && (
        <div
          className="off-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="off-modal-title"
          onClick={() => setSelectedComplaint(null)}
        >
          <div className="off-modal" onClick={(e) => e.stopPropagation()}>
            <div className="off-modal-head">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.3rem' }}>
                  <strong style={{ color: 'var(--color-primary-dark)' }}>
                    {selectedComplaint.tracking_id}
                  </strong>
                  <StatusBadge status={selectedComplaint.status} />
                </div>
                <h2 id="off-modal-title" style={{ margin: 0, fontSize: '1.2rem' }}>
                  {selectedComplaint.title}
                </h2>
              </div>
              <button
                type="button"
                className="off-modal-close"
                onClick={() => setSelectedComplaint(null)}
              >
                Close
              </button>
            </div>

            <dl className="off-detail-grid">
              <div className="off-detail-item">
                <dt>Citizen Name</dt>
                <dd>{selectedComplaint.citizen_name || 'Citizen'}</dd>
              </div>
              <div className="off-detail-item">
                <dt>Category</dt>
                <dd>{selectedComplaint.category || selectedComplaint.department_name}</dd>
              </div>
              <div className="off-detail-item">
                <dt>Priority</dt>
                <dd style={{ textTransform: 'uppercase' }}>
                  {selectedComplaint.priority || 'medium'}
                </dd>
              </div>
              <div className="off-detail-item">
                <dt>Submitted On</dt>
                <dd>{new Date(selectedComplaint.created_at).toLocaleString()}</dd>
              </div>
              {selectedComplaint.ai_confidence != null && (
                <div className="off-detail-item">
                  <dt>AI Confidence</dt>
                  <dd>{Math.round(Number(selectedComplaint.ai_confidence) * 100)}%</dd>
                </div>
              )}
              {selectedComplaint.latitude != null && selectedComplaint.longitude != null && (
                <div className="off-detail-item">
                  <dt>Location Coordinates</dt>
                  <dd>
                    <a
                      href={`https://www.google.com/maps?q=${selectedComplaint.latitude},${selectedComplaint.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {Number(selectedComplaint.latitude).toFixed(4)},{' '}
                      {Number(selectedComplaint.longitude).toFixed(4)}
                    </a>
                  </dd>
                </div>
              )}
            </dl>

            <div style={{ marginBottom: '1rem' }}>
              <strong style={{ fontSize: '0.88rem', color: 'var(--color-primary-dark)' }}>
                Citizen Description
              </strong>
              <p style={{ margin: '0.35rem 0 0', color: 'var(--color-text)' }}>
                {selectedComplaint.description}
              </p>
              {selectedComplaint.ai_explanation && (
                <p style={{ margin: '0.45rem 0 0', fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                  <strong>AI Classification Note:</strong> {selectedComplaint.ai_explanation}
                </p>
              )}
            </div>

            {selectedComplaint.before_photo_url && (
              <div style={{ marginBottom: '1rem' }}>
                <strong style={{ display: 'block', fontSize: '0.88rem', marginBottom: '0.4rem' }}>
                  Citizen Submitted Photograph
                </strong>
                <img
                  src={selectedComplaint.before_photo_url}
                  alt={`Submitted evidence for ${selectedComplaint.title}`}
                  className="off-photo-preview"
                />
              </div>
            )}

            {selectedComplaint.status !== 'closed' && selectedComplaint.status !== 'rejected' && (
              <form
                onSubmit={handleUpdateProgress}
                className="auth-form"
                style={{ borderTop: '1px solid var(--color-border)', paddingTop: '1rem' }}
              >
                <h3 style={{ margin: '0 0 0.5rem', fontSize: '1rem', color: 'var(--color-primary-dark)' }}>
                  Update Grievance Status
                </h3>

                {updateError && (
                  <div className="auth-status auth-status-error" role="alert">
                    {updateError}
                  </div>
                )}
                {updateSuccess && (
                  <div className="auth-status auth-status-success" role="status">
                    {updateSuccess}
                  </div>
                )}

                <div className="auth-field">
                  <label className="auth-label" htmlFor="official-next-status">
                    New Status
                  </label>
                  <select
                    id="official-next-status"
                    className="auth-input"
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value)}
                  >
                    <option value="assigned">Assigned</option>
                    <option value="in_progress">In Progress</option>
                    <option value="resolved">Resolved</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </div>

                <div className="auth-field">
                  <label className="auth-label" htmlFor="official-remarks">
                    Progress Notes
                  </label>
                  <input
                    id="official-remarks"
                    type="text"
                    className="auth-input"
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Add inspection or progress notes..."
                  />
                </div>

                {nextStatus === 'resolved' && (
                  <>
                    <div className="auth-field">
                      <label className="auth-label" htmlFor="official-res-desc">
                        Resolution Description <span className="auth-required">*</span>
                      </label>
                      <textarea
                        id="official-res-desc"
                        className="auth-input"
                        rows={3}
                        value={resolutionDescription}
                        onChange={(e) => setResolutionDescription(e.target.value)}
                        placeholder="Describe the corrective work completed..."
                      />
                    </div>

                    <div className="auth-field">
                      <label className="auth-label" htmlFor="official-action-taken">
                        Action Taken
                      </label>
                      <input
                        id="official-action-taken"
                        type="text"
                        className="auth-input"
                        value={actionTaken}
                        onChange={(e) => setActionTaken(e.target.value)}
                        placeholder="e.g. Potholes filled and resurfaced"
                      />
                    </div>

                    <div className="auth-field">
                      <label className="auth-label" htmlFor="official-after-photo-file">
                        Upload Resolution Photograph (optional)
                      </label>
                      <input
                        id="official-after-photo-file"
                        type="file"
                        accept="image/*"
                        className="auth-input"
                        onChange={handlePhotoFileChange}
                      />
                      {afterPhotoUrl && (
                        <img
                          src={afterPhotoUrl}
                          alt="Resolution preview"
                          className="off-photo-preview"
                          style={{ marginTop: '0.5rem' }}
                        />
                      )}
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  className="btn btn-primary auth-submit-btn auth-submit-official"
                  disabled={updating}
                >
                  {updating ? 'Saving Update...' : 'Save Progress Update'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default OfficialDashboard
