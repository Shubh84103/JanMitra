import { useCallback, useEffect, useState } from 'react'
import {
  clearOfficialSession,
  fetchOfficialWorkers,
  updateOfficialWorkerAvailability,
} from '../../utils/authApi.js'

const AVAILABILITY_OPTIONS = [
  'Available',
  'Assigned',
  'On Duty',
  'On Leave',
  'Inactive',
]

function getAvailabilityClass(status) {
  switch (status) {
    case 'Available':
      return 'off-worker-badge-available'
    case 'Assigned':
      return 'off-worker-badge-assigned'
    case 'On Duty':
      return 'off-worker-badge-onduty'
    case 'On Leave':
      return 'off-worker-badge-leave'
    case 'Inactive':
      return 'off-worker-badge-inactive'
    default:
      return 'off-worker-badge-available'
  }
}

function WorkersStaffPanel({ official, token, onBack, onUnauthorized }) {
  const [workers, setWorkers] = useState([])
  const [statistics, setStatistics] = useState({
    total_workers: 0,
    available_workers: 0,
    assigned_workers: 0,
    on_duty_workers: 0,
    on_leave_workers: 0,
    inactive_workers: 0,
  })
  const [filterOptions, setFilterOptions] = useState({ designations: [], areas: [] })

  const [search, setSearch] = useState('')
  const [designation, setDesignation] = useState('')
  const [availability, setAvailability] = useState('')
  const [area, setArea] = useState('')

  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')
  const [selectedWorker, setSelectedWorker] = useState(null)

  const [nextAvailability, setNextAvailability] = useState('Available')
  const [nextTask, setNextTask] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveSuccess, setSaveSuccess] = useState('')

  const loadWorkers = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setErrorMessage('')

    const result = await fetchOfficialWorkers(token, {
      search: search.trim(),
      designation,
      availability,
      area,
    })
    setLoading(false)

    if (!result.ok) {
      if (result.status === 401 || result.status === 403) {
        clearOfficialSession()
        onUnauthorized()
        return
      }
      setErrorMessage(result.message || 'Failed to load department workers.')
      return
    }

    const payload = result.data?.data || {}
    const list = payload.workers || []
    setWorkers(list)
    if (payload.statistics) {
      setStatistics(payload.statistics)
    }
    if (payload.filters) {
      setFilterOptions(payload.filters)
    }

    setSelectedWorker((prev) => {
      if (!prev) return null
      return list.find((item) => item.id === prev.id) || null
    })
  }, [token, search, designation, availability, area, onUnauthorized])

  useEffect(() => {
    loadWorkers()
  }, [loadWorkers])

  const openWorkerModal = (worker) => {
    setSelectedWorker(worker)
    setNextAvailability(worker.availability_status || 'Available')
    setNextTask(worker.current_task || '')
    setSaveError('')
    setSaveSuccess('')
  }

  const handleSaveAvailability = async (event) => {
    event.preventDefault()
    if (!selectedWorker || !token) return

    setSaving(true)
    setSaveError('')
    setSaveSuccess('')

    try {
      const result = await updateOfficialWorkerAvailability(
        token,
        selectedWorker.id,
        {
          availability_status: nextAvailability,
          current_task: nextTask.trim(),
        }
      )

      if (!result.ok) {
        setSaveError(result.message || 'Failed to update worker availability.')
        return
      }

      setSaveSuccess('Worker availability updated.')
      await loadWorkers()
    } catch {
      setSaveError('Unexpected error while updating worker availability.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="off-dash-main">
      <section className="dash-card off-header-card">
        <div>
          <h1 className="off-header-title">
            Workers &amp; Staff — {official?.department}
          </h1>
          <p className="off-header-meta">
            Assigned Area: {official?.assigned_area || 'All Department Areas'}
          </p>
        </div>
        <button type="button" className="dash-home-link" onClick={onBack}>
          &larr; Back to Dashboard
        </button>
      </section>

      {errorMessage && (
        <div className="auth-status auth-status-error" role="alert">
          {errorMessage}
        </div>
      )}

      <section className="off-stats-grid" aria-label="Worker statistics">
        <div className="off-stat-card off-worker-stat" style={{ '--stat-accent': '#1b5e20' }}>
          <div className="off-stat-top">
            <span className="off-stat-label">Total Workers</span>
            <span className="off-stat-count">{statistics.total_workers}</span>
          </div>
          <span className="off-stat-hint">Active roster in your scope</span>
        </div>

        <div className="off-stat-card off-worker-stat" style={{ '--stat-accent': '#15803d' }}>
          <div className="off-stat-top">
            <span className="off-stat-label">Available Workers</span>
            <span className="off-stat-count">{statistics.available_workers}</span>
          </div>
          <span className="off-stat-hint">Ready for grievance assignment</span>
        </div>

        <div className="off-stat-card off-worker-stat" style={{ '--stat-accent': '#0369a1' }}>
          <div className="off-stat-top">
            <span className="off-stat-label">Currently Assigned</span>
            <span className="off-stat-count">{statistics.assigned_workers}</span>
          </div>
          <span className="off-stat-hint">
            Plus {statistics.on_duty_workers} On Duty in field
          </span>
        </div>

        <div className="off-stat-card off-worker-stat" style={{ '--stat-accent': '#b45309' }}>
          <div className="off-stat-top">
            <span className="off-stat-label">Workers on Leave</span>
            <span className="off-stat-count">{statistics.on_leave_workers}</span>
          </div>
          <span className="off-stat-hint">Temporarily unavailable</span>
        </div>
      </section>

      <section className="dash-card">
        <div className="off-workers-filters">
          <div className="auth-field" style={{ margin: 0 }}>
            <label className="auth-label" htmlFor="worker-search">
              Search Name or Employee ID
            </label>
            <input
              id="worker-search"
              type="text"
              className="auth-input"
              placeholder="e.g. Ravi Kumar or EMP-RD-101"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="auth-field" style={{ margin: 0 }}>
            <label className="auth-label" htmlFor="worker-designation">
              Designation
            </label>
            <select
              id="worker-designation"
              className="auth-input"
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
            >
              <option value="">All Designations</option>
              {filterOptions.designations.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="auth-field" style={{ margin: 0 }}>
            <label className="auth-label" htmlFor="worker-availability">
              Availability
            </label>
            <select
              id="worker-availability"
              className="auth-input"
              value={availability}
              onChange={(e) => setAvailability(e.target.value)}
            >
              <option value="">All Statuses</option>
              {AVAILABILITY_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="auth-field" style={{ margin: 0 }}>
            <label className="auth-label" htmlFor="worker-area">
              Area / Ward
            </label>
            <select
              id="worker-area"
              className="auth-input"
              value={area}
              onChange={(e) => setArea(e.target.value)}
            >
              <option value="">All Areas</option>
              {filterOptions.areas.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <p style={{ color: 'var(--color-text-secondary)', marginTop: '1rem' }}>
            Loading department workers...
          </p>
        ) : workers.length === 0 ? (
          <div
            style={{
              marginTop: '1rem',
              padding: '2rem 1rem',
              textAlign: 'center',
              color: 'var(--color-text-secondary)',
              background: 'var(--color-surface-soft)',
              borderRadius: '0.6rem',
              border: '1px dashed var(--color-border-strong)',
            }}
          >
            No workers match the current filters for {official?.department}.
          </div>
        ) : (
          <div className="off-table-wrap" style={{ marginTop: '1rem' }}>
            <table className="off-table">
              <thead>
                <tr>
                  <th>Employee ID</th>
                  <th>Worker Name</th>
                  <th>Designation</th>
                  <th>Assigned Area</th>
                  <th>Contact</th>
                  <th>Availability</th>
                  <th>Current Grievance</th>
                  <th>Active Tasks</th>
                  <th>Workload / Task</th>
                </tr>
              </thead>
              <tbody>
                {workers.map((w) => (
                  <tr key={w.id} onClick={() => openWorkerModal(w)}>
                    <td style={{ fontWeight: 700, color: 'var(--color-primary-dark)', whiteSpace: 'nowrap' }}>
                      {w.employee_id}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{w.name}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                        {w.department}
                      </div>
                    </td>
                    <td>{w.designation}</td>
                    <td>{w.assigned_area}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {w.contact_number || 'Not available'}
                    </td>
                    <td>
                      <span className={`off-worker-badge ${getAvailabilityClass(w.availability_status)}`}>
                        {w.availability_status}
                      </span>
                    </td>
                    <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {w.current_grievance_id || '—'}
                    </td>
                    <td style={{ fontWeight: 700, textAlign: 'center' }}>
                      {w.active_grievance_count}
                    </td>
                    <td style={{ maxWidth: '220px', fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                      {w.current_task || 'No active task note'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedWorker && (
        <div
          className="off-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="worker-modal-title"
          onClick={() => setSelectedWorker(null)}
        >
          <div className="off-modal" onClick={(e) => e.stopPropagation()}>
            <div className="off-modal-head">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.3rem' }}>
                  <strong style={{ color: 'var(--color-primary-dark)' }}>
                    {selectedWorker.employee_id}
                  </strong>
                  <span className={`off-worker-badge ${getAvailabilityClass(selectedWorker.availability_status)}`}>
                    {selectedWorker.availability_status}
                  </span>
                </div>
                <h2 id="worker-modal-title" style={{ margin: 0, fontSize: '1.2rem' }}>
                  {selectedWorker.name}
                </h2>
              </div>
              <button
                type="button"
                className="off-modal-close"
                onClick={() => setSelectedWorker(null)}
              >
                Close
              </button>
            </div>

            <dl className="off-detail-grid">
              <div className="off-detail-item">
                <dt>Designation</dt>
                <dd>{selectedWorker.designation}</dd>
              </div>
              <div className="off-detail-item">
                <dt>Department</dt>
                <dd>{selectedWorker.department}</dd>
              </div>
              <div className="off-detail-item">
                <dt>Assigned Area</dt>
                <dd>{selectedWorker.assigned_area}</dd>
              </div>
              <div className="off-detail-item">
                <dt>Official Contact</dt>
                <dd>{selectedWorker.contact_number || 'Not available'}</dd>
              </div>
            </dl>

            <div style={{ marginBottom: '1rem' }}>
              <h3 style={{ margin: '0 0 0.5rem', fontSize: '0.98rem', color: 'var(--color-primary-dark)' }}>
                Current Assignments ({selectedWorker.active_assignments?.length || 0})
              </h3>
              {!selectedWorker.active_assignments?.length ? (
                <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
                  No active grievance assignments.
                </p>
              ) : (
                <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
                  {selectedWorker.active_assignments.map((a) => (
                    <li
                      key={a.id}
                      style={{
                        padding: '0.7rem',
                        borderRadius: '0.5rem',
                        border: '1px solid var(--color-border)',
                        background: 'var(--color-surface-soft)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                        <strong>{a.tracking_id}</strong>
                        <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                          Assigned: {new Date(a.assigned_at).toLocaleDateString()}
                        </span>
                      </div>
                      <div style={{ fontWeight: 600, marginTop: '0.2rem' }}>{a.complaint_title}</div>
                      {a.task_progress && (
                        <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)', marginTop: '0.2rem' }}>
                          Progress: {a.task_progress}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div style={{ marginBottom: '1rem' }}>
              <h3 style={{ margin: '0 0 0.5rem', fontSize: '0.98rem', color: 'var(--color-primary-dark)' }}>
                Completed Assignments ({selectedWorker.completed_assignments?.length || 0})
              </h3>
              {!selectedWorker.completed_assignments?.length ? (
                <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
                  No completed assignments recorded yet.
                </p>
              ) : (
                <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
                  {selectedWorker.completed_assignments.map((a) => (
                    <li
                      key={a.id}
                      style={{
                        padding: '0.7rem',
                        borderRadius: '0.5rem',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                        <strong>{a.tracking_id}</strong>
                        <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                          Completed:{' '}
                          {a.completed_at
                            ? new Date(a.completed_at).toLocaleDateString()
                            : '—'}
                        </span>
                      </div>
                      <div style={{ fontWeight: 600, marginTop: '0.2rem' }}>{a.complaint_title}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <form
              onSubmit={handleSaveAvailability}
              className="auth-form"
              style={{ borderTop: '1px solid var(--color-border)', paddingTop: '1rem' }}
            >
              <h3 style={{ margin: 0, fontSize: '0.98rem', color: 'var(--color-primary-dark)' }}>
                Update Availability &amp; Current Task
              </h3>

              {saveError && (
                <div className="auth-status auth-status-error" role="alert">
                  {saveError}
                </div>
              )}
              {saveSuccess && (
                <div className="auth-status auth-status-success" role="status">
                  {saveSuccess}
                </div>
              )}

              <div className="auth-field">
                <label className="auth-label" htmlFor="worker-next-availability">
                  Availability Status
                </label>
                <select
                  id="worker-next-availability"
                  className="auth-input"
                  value={nextAvailability}
                  onChange={(e) => setNextAvailability(e.target.value)}
                >
                  {AVAILABILITY_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="auth-field">
                <label className="auth-label" htmlFor="worker-next-task">
                  Current Task / Workload Note
                </label>
                <input
                  id="worker-next-task"
                  type="text"
                  className="auth-input"
                  value={nextTask}
                  onChange={(e) => setNextTask(e.target.value)}
                  placeholder="Describe current field activity or assignment..."
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary auth-submit-btn auth-submit-official"
                disabled={saving}
              >
                {saving ? 'Updating...' : 'Save Worker Status'}
              </button>
            </form>
          </div>
        </div>
      )}
    </main>
  )
}

export default WorkersStaffPanel
