import { useCallback, useEffect, useState } from 'react'
import '../dashboard/CitizenDashboard.css'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(
  /\/+$/,
  ''
)

const DECISIONS = [
  { value: 'genuine', label: 'Genuine' },
  { value: 'needs_info', label: 'Needs Information' },
  { value: 'confirmed_duplicate', label: 'Confirmed Duplicate' },
  { value: 'suspicious', label: 'Suspicious' },
  { value: 'rejected', label: 'Rejected' },
]

function resolveToken(propToken) {
  if (propToken) return propToken
  try {
    const direct = window.sessionStorage.getItem('janmitra_access_token')
    if (direct) return direct
    const officialRaw = window.sessionStorage.getItem('janmitra_official_session')
    if (officialRaw) {
      const parsed = JSON.parse(officialRaw)
      if (parsed?.access_token) return parsed.access_token
    }
  } catch {
    // Ignore storage read errors
  }
  return ''
}

function OfficialReviewPortal({ onNavigateHome, onNavigate, sessionToken = null }) {
  const token = resolveToken(sessionToken)

  const [riskFilter, setRiskFilter] = useState('')
  const [duplicatesOnly, setDuplicatesOnly] = useState(false)
  const [queue, setQueue] = useState([])
  const [queueLoading, setQueueLoading] = useState(false)
  const [queueError, setQueueError] = useState('')

  const [selectedId, setSelectedId] = useState('')
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')

  const [decision, setDecision] = useState('genuine')
  const [reason, setReason] = useState('')
  const [linkedComplaintId, setLinkedComplaintId] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submitSuccess, setSubmitSuccess] = useState('')

  const loadQueue = useCallback(async () => {
    if (!token) return
    setQueueLoading(true)
    setQueueError('')

    try {
      const params = new URLSearchParams()
      if (riskFilter) params.set('risk', riskFilter)
      if (duplicatesOnly) params.set('duplicates_only', 'true')
      const qs = params.toString()

      const response = await fetch(
        `${API_BASE_URL}/api/grievances/review-queue${qs ? `?${qs}` : ''}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      )
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setQueueError(data.message || 'Failed to load verification review queue.')
        setQueue([])
        return
      }
      setQueue(Array.isArray(data.items) ? data.items : [])
    } catch {
      setQueueError('Unable to reach backend verification service.')
    } finally {
      setQueueLoading(false)
    }
  }, [token, riskFilter, duplicatesOnly])

  const loadDetail = useCallback(
    async (complaintId) => {
      if (!token || !complaintId) return
      setSelectedId(complaintId)
      setDetailLoading(true)
      setDetailError('')
      setSubmitError('')
      setSubmitSuccess('')

      try {
        const response = await fetch(
          `${API_BASE_URL}/api/grievances/${encodeURIComponent(complaintId)}/verification`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        )
        const data = await response.json().catch(() => ({}))
        if (!response.ok) {
          setDetailError(data.message || 'Failed to load verification detail.')
          setDetail(null)
          return
        }
        setDetail(data)
        const firstCandidate = data?.assessment?.duplicate_candidates?.[0]?.id || ''
        setLinkedComplaintId(firstCandidate ? String(firstCandidate) : '')
      } catch {
        setDetailError('Unable to reach backend verification service.')
      } finally {
        setDetailLoading(false)
      }
    },
    [token]
  )

  useEffect(() => {
    loadQueue()
  }, [loadQueue])

  const handleSubmitDecision = async (event) => {
    event.preventDefault()
    if (!token || !selectedId) return

    if (decision === 'rejected' && !reason.trim()) {
      setSubmitError('A recorded reason is required when rejecting a grievance.')
      return
    }
    if (decision === 'confirmed_duplicate' && !linkedComplaintId.trim()) {
      setSubmitError('Please provide the linked grievance ID to confirm a duplicate.')
      return
    }

    setSubmitting(true)
    setSubmitError('')
    setSubmitSuccess('')

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/grievances/${encodeURIComponent(selectedId)}/decision`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            decision,
            reason: reason.trim() || undefined,
            linked_complaint_id:
              decision === 'confirmed_duplicate' ? linkedComplaintId.trim() : undefined,
          }),
        }
      )
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setSubmitError(data.message || 'Failed to record verification decision.')
        return
      }
      setSubmitSuccess(data.message || 'Verification decision recorded.')
      setReason('')
      await loadDetail(selectedId)
      await loadQueue()
    } catch {
      setSubmitError('Unable to reach backend verification service.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="dash-shell">
      <header className="dash-topbar">
        <div className="dash-topbar-left">
          <button type="button" className="nav-brand nav-brand-btn" onClick={onNavigateHome}>
            <span className="brand-mark" aria-hidden="true">JM</span>
            <span className="brand-name">JanMitra</span>
          </button>
          <span className="dash-portal-tag">Official Verification Portal</span>
        </div>

        <div className="dash-topbar-right">
          <button type="button" className="dash-home-link" onClick={onNavigateHome}>
            Back to Home
          </button>
        </div>
      </header>

      <main style={{ maxWidth: '1200px', width: '100%', margin: '0 auto', padding: '1.5rem' }}>
        {!token ? (
          <section className="dash-card">
            <h1 style={{ margin: '0 0 0.5rem', fontSize: '1.35rem', color: 'var(--color-primary-dark)' }}>
              Official Authentication Required
            </h1>
            <p style={{ margin: '0 0 1rem', color: 'var(--color-text-secondary)' }}>
              Sign in as an authorized government officer or admin to access the AI verification review queue and record audit decisions.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onNavigate?.('official-login')}
            >
              Go to Official Login
            </button>
          </section>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.25rem', alignItems: 'start' }}>
            <section className="dash-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
                <h1 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--color-primary-dark)' }}>
                  Verification Review Queue ({queue.length})
                </h1>
                <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <select
                    aria-label="Filter by AI risk category"
                    className="auth-input"
                    style={{ width: 'auto', padding: '0.35rem 0.6rem' }}
                    value={riskFilter}
                    onChange={(e) => setRiskFilter(e.target.value)}
                  >
                    <option value="">All Risk Levels</option>
                    <option value="High">High Risk</option>
                    <option value="Medium">Medium Risk</option>
                    <option value="Low">Low Risk</option>
                  </select>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.84rem' }}>
                    <input
                      type="checkbox"
                      checked={duplicatesOnly}
                      onChange={(e) => setDuplicatesOnly(e.target.checked)}
                    />
                    Duplicates only
                  </label>
                </div>
              </div>

              {queueError && (
                <div className="auth-status auth-status-error" role="alert" style={{ marginBottom: '0.85rem' }}>
                  {queueError}
                </div>
              )}

              {queueLoading ? (
                <p style={{ color: 'var(--color-text-secondary)' }}>Loading review queue...</p>
              ) : queue.length === 0 ? (
                <p style={{ color: 'var(--color-text-secondary)' }}>
                  No grievances currently in the verification review queue.
                </p>
              ) : (
                <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.7rem' }}>
                  {queue.map((item) => {
                    const complaint = item.complaints || {}
                    const isSelected = selectedId === item.complaint_id
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => loadDetail(item.complaint_id)}
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            padding: '0.85rem',
                            borderRadius: '0.6rem',
                            border: isSelected ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                            background: isSelected ? 'var(--color-surface-soft)' : 'var(--color-surface)',
                            cursor: 'pointer',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', marginBottom: '0.25rem' }}>
                            <strong style={{ fontSize: '0.92rem' }}>
                              {complaint.title || item.complaint_id}
                            </strong>
                            <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--color-primary-dark)' }}>
                              Risk: {item.risk_category}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>
                            {item.predicted_category || complaint.category || 'Unclassified'} ·{' '}
                            {item.possible_duplicate ? 'Possible Duplicate' : 'Unique Candidate'}
                          </div>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>

            <section className="dash-card">
              <h2 style={{ margin: '0 0 0.85rem', fontSize: '1.15rem', color: 'var(--color-primary-dark)' }}>
                Grievance Verification Detail
              </h2>

              {detailError && (
                <div className="auth-status auth-status-error" role="alert" style={{ marginBottom: '0.85rem' }}>
                  {detailError}
                </div>
              )}

              {detailLoading ? (
                <p style={{ color: 'var(--color-text-secondary)' }}>Loading verification detail...</p>
              ) : !detail ? (
                <p style={{ color: 'var(--color-text-secondary)' }}>
                  Select a grievance from the review queue to inspect AI risk assessment, duplicate candidates, and audit history.
                </p>
              ) : (
                <div style={{ display: 'grid', gap: '1rem' }}>
                  <div>
                    <h3 style={{ margin: '0 0 0.35rem', fontSize: '1.05rem' }}>
                      {detail.complaint?.title}
                    </h3>
                    <p style={{ margin: '0 0 0.5rem', color: 'var(--color-text-secondary)', fontSize: '0.92rem' }}>
                      {detail.complaint?.description}
                    </p>
                    <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>
                      Status: <strong>{detail.complaint?.status}</strong> · Priority:{' '}
                      <strong>{detail.complaint?.priority}</strong>
                    </div>
                  </div>

                  {detail.assessment && (
                    <div style={{ padding: '0.85rem', borderRadius: '0.6rem', background: 'var(--color-surface-soft)', border: '1px solid var(--color-border)' }}>
                      <strong style={{ display: 'block', marginBottom: '0.35rem', color: 'var(--color-primary-dark)' }}>
                        AI Risk &amp; Duplicate Assessment
                      </strong>
                      <div style={{ fontSize: '0.86rem', display: 'grid', gap: '0.25rem' }}>
                        <div>Risk Category: <strong>{detail.assessment.risk_category}</strong></div>
                        <div>Heuristic Risk Index: {detail.assessment.heuristic_risk_index}</div>
                        <div>Recommended Action: {detail.assessment.recommended_action}</div>
                        {detail.assessment.explanation_summary && (
                          <div>Summary: {detail.assessment.explanation_summary}</div>
                        )}
                        {Array.isArray(detail.assessment.duplicate_candidates) &&
                          detail.assessment.duplicate_candidates.length > 0 && (
                            <div style={{ marginTop: '0.35rem' }}>
                              <strong>Duplicate Candidates:</strong>
                              <ul style={{ margin: '0.25rem 0 0', paddingLeft: '1.1rem' }}>
                                {detail.assessment.duplicate_candidates.map((cand) => (
                                  <li key={cand.id}>
                                    {cand.id} — Similarity: {Math.round((cand.similarity || 0) * 100)}%
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                      </div>
                    </div>
                  )}

                  <form onSubmit={handleSubmitDecision} className="auth-form">
                    <strong style={{ fontSize: '0.95rem', color: 'var(--color-primary-dark)' }}>
                      Record Official Verification Decision
                    </strong>

                    {submitError && (
                      <div className="auth-status auth-status-error" role="alert">
                        {submitError}
                      </div>
                    )}
                    {submitSuccess && (
                      <div className="auth-status auth-status-success" role="status">
                        {submitSuccess}
                      </div>
                    )}

                    <div className="auth-field">
                      <label className="auth-label" htmlFor="review-decision">Decision</label>
                      <select
                        id="review-decision"
                        className="auth-input"
                        value={decision}
                        onChange={(e) => setDecision(e.target.value)}
                      >
                        {DECISIONS.map((d) => (
                          <option key={d.value} value={d.value}>{d.label}</option>
                        ))}
                      </select>
                    </div>

                    {decision === 'confirmed_duplicate' && (
                      <div className="auth-field">
                        <label className="auth-label" htmlFor="review-linked-id">
                          Linked Original Grievance ID
                        </label>
                        <input
                          id="review-linked-id"
                          type="text"
                          className="auth-input"
                          value={linkedComplaintId}
                          onChange={(e) => setLinkedComplaintId(e.target.value)}
                          placeholder="UUID of original grievance"
                        />
                      </div>
                    )}

                    <div className="auth-field">
                      <label className="auth-label" htmlFor="review-reason">
                        Reason / Review Notes {decision === 'rejected' ? '*' : ''}
                      </label>
                      <textarea
                        id="review-reason"
                        className="auth-input"
                        rows={2}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Add verification notes..."
                      />
                    </div>

                    <button
                      type="submit"
                      className="btn btn-primary auth-submit-btn auth-submit-official"
                      disabled={submitting}
                    >
                      {submitting ? 'Recording...' : 'Submit Verification Decision'}
                    </button>
                  </form>

                  <div>
                    <strong style={{ display: 'block', marginBottom: '0.35rem', fontSize: '0.92rem' }}>
                      Audit History ({detail.auditHistory?.length || 0})
                    </strong>
                    {!detail.auditHistory?.length ? (
                      <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                        No audit entries recorded yet.
                      </p>
                    ) : (
                      <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.4rem', fontSize: '0.82rem' }}>
                        {detail.auditHistory.map((entry) => (
                          <li key={entry.id} style={{ padding: '0.5rem', borderRadius: '0.45rem', border: '1px solid var(--color-border)' }}>
                            <strong>{entry.action}</strong> ({entry.actor_role}) ·{' '}
                            {new Date(entry.created_at).toLocaleString()}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  )
}

export default OfficialReviewPortal
