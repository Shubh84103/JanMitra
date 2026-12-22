import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  clearOfficialSession,
  fetchHodCategoryAnalytics,
  fetchHodDashboard,
  fetchHodOfficialDetail,
  getOfficialSession,
  logoutOfficialPortal,
} from '../../utils/authApi.js'
import StatusBadge from './StatusBadge.jsx'
import './CitizenDashboard.css'
import './OfficialDashboard.css'
import './HodDashboard.css'

const STATUS_META = [
  { key: 'submitted', label: 'Submitted', color: '#b45309' },
  { key: 'assigned', label: 'Assigned', color: '#6d28d9' },
  { key: 'in_progress', label: 'In Progress', color: '#0369a1' },
  { key: 'resolved', label: 'Resolved', color: '#1b5e20' },
]

const TREND_RANGES = [
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: '90d', label: 'Last 3 months' },
  { key: 'custom', label: 'Custom range' },
]

const CATEGORY_RANGES = [
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: '90d', label: 'Last 3 months' },
  { key: 'all', label: 'All time' },
  { key: 'custom', label: 'Custom range' },
]

function formatAvgResolution(hours) {
  if (hours == null) return 'No resolved timestamps yet'
  if (hours < 24) return `${hours} hrs`
  return `${(hours / 24).toFixed(1)} days`
}

function HodDashboard({ onNavigateHome, onLogout }) {
  const session = getOfficialSession()
  const hod = session?.user
  const token = session?.access_token

  const [dashboard, setDashboard] = useState(null)
  const [trendRange, setTrendRange] = useState('30d')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')

  // Section 1: Selected Government Official drill-down
  const [selectedOfficialId, setSelectedOfficialId] = useState('')
  const [officialDetail, setOfficialDetail] = useState(null)
  const [officialDetailLoading, setOfficialDetailLoading] = useState(false)
  const [officialDetailError, setOfficialDetailError] = useState('')
  const [officialStatusFilter, setOfficialStatusFilter] = useState('')
  const [officialSearchQuery, setOfficialSearchQuery] = useState('')

  // Section 2: City-Wide Category Analysis
  const [categoryData, setCategoryData] = useState({ total: 0, categories: [] })
  const [categoryRange, setCategoryRange] = useState('all')
  const [categoryFrom, setCategoryFrom] = useState('')
  const [categoryTo, setCategoryTo] = useState('')
  const [categoryLoading, setCategoryLoading] = useState(false)
  const [selectedCategoryName, setSelectedCategoryName] = useState('')

  // Recent Grievances & Detail modal
  const [statusFilter, setStatusFilter] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedComplaint, setSelectedComplaint] = useState(null)

  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')
  const tableSectionRef = useRef(null)

  const loadDashboard = useCallback(async () => {
    if (!token) return
    if (trendRange === 'custom' && (!customFrom || !customTo)) return

    setLoading(true)
    setErrorMessage('')

    const result = await fetchHodDashboard(token, {
      range: trendRange,
      from: trendRange === 'custom' ? customFrom : '',
      to: trendRange === 'custom' ? customTo : '',
    })
    setLoading(false)

    if (!result.ok) {
      if (result.status === 401 || result.status === 403) {
        clearOfficialSession()
        onLogout()
        return
      }
      setErrorMessage(result.message || 'Failed to load HOD department dashboard.')
      return
    }

    setDashboard(result.data?.data || null)
  }, [token, trendRange, customFrom, customTo, onLogout])

  const loadCategories = useCallback(async () => {
    if (!token) return
    if (categoryRange === 'custom' && (!categoryFrom || !categoryTo)) return

    setCategoryLoading(true)
    const result = await fetchHodCategoryAnalytics(token, {
      range: categoryRange,
      from: categoryRange === 'custom' ? categoryFrom : '',
      to: categoryRange === 'custom' ? categoryTo : '',
    })
    setCategoryLoading(false)

    if (result.ok && result.data?.data) {
      setCategoryData(result.data.data)
    }
  }, [token, categoryRange, categoryFrom, categoryTo])

  useEffect(() => {
    loadDashboard()
  }, [loadDashboard])

  useEffect(() => {
    loadCategories()
  }, [loadCategories])

  const handleOpenOfficialDetail = async (officialId) => {
    if (!token || !officialId) return
    setSelectedOfficialId(officialId)
    setOfficialDetailLoading(true)
    setOfficialDetailError('')
    setOfficialStatusFilter('')
    setOfficialSearchQuery('')

    const result = await fetchHodOfficialDetail(token, officialId)
    setOfficialDetailLoading(false)

    if (!result.ok) {
      setOfficialDetailError(result.message || 'Failed to load official performance.')
      return
    }

    setOfficialDetail(result.data?.data || null)
  }

  const handleBackToOfficials = () => {
    setSelectedOfficialId('')
    setOfficialDetail(null)
    setOfficialDetailError('')
  }

  const handleLogoutClick = async () => {
    if (token) {
      await logoutOfficialPortal(token)
    }
    clearOfficialSession()
    onLogout()
  }

  const stats = dashboard?.statistics || {
    total: 0,
    submitted: 0,
    assigned: 0,
    in_progress: 0,
    resolved: 0,
    pending: 0,
    resolution_rate: 0,
    avg_resolution_hours: null,
    overdue_count: 0,
    escalated_count: 0,
    active_officials: 0,
    total_workers: 0,
    available_workers: 0,
  }

  const allComplaints = dashboard?.complaints || []
  const trends = dashboard?.trends || []
  const officialPerf = dashboard?.official_performance || []
  const escalated = dashboard?.escalated_complaints || []

  const filteredComplaints = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase()
    return allComplaints.filter((c) => {
      if (statusFilter) {
        if (statusFilter === 'submitted') {
          if (c.status !== 'submitted' && c.status !== 'classified') return false
        } else if (statusFilter === 'resolved') {
          if (c.status !== 'resolved' && c.status !== 'closed') return false
        } else if (c.status !== statusFilter) {
          return false
        }
      }
      if (needle) {
        const hay = `${c.tracking_id} ${c.title} ${c.category || ''} ${c.assigned_official || ''}`.toLowerCase()
        if (!hay.includes(needle)) return false
      }
      return true
    })
  }, [allComplaints, statusFilter, searchQuery])

  const filteredOfficialComplaints = useMemo(() => {
    const list = officialDetail?.complaints || []
    const needle = officialSearchQuery.trim().toLowerCase()
    return list.filter((c) => {
      if (officialStatusFilter) {
        if (officialStatusFilter === 'submitted') {
          if (c.status !== 'submitted' && c.status !== 'classified') return false
        } else if (officialStatusFilter === 'resolved') {
          if (c.status !== 'resolved' && c.status !== 'closed') return false
        } else if (c.status !== officialStatusFilter) {
          return false
        }
      }
      if (needle) {
        const hay = `${c.tracking_id} ${c.title}`.toLowerCase()
        if (!hay.includes(needle)) return false
      }
      return true
    })
  }, [officialDetail, officialStatusFilter, officialSearchQuery])

  const selectedCategoryObj = useMemo(() => {
    if (!selectedCategoryName) return null
    return (
      (categoryData.categories || []).find(
        (c) => c.category === selectedCategoryName
      ) || null
    )
  }, [categoryData.categories, selectedCategoryName])

  const handleStatusSegmentClick = (statusKey) => {
    setStatusFilter((prev) => (prev === statusKey ? '' : statusKey))
    tableSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  // Doughnut geometry
  const doughnutSegments = useMemo(() => {
    const values = STATUS_META.map((m) => ({
      ...m,
      count: stats[m.key] || 0,
    }))
    const sum = values.reduce((acc, v) => acc + v.count, 0)
    const radius = 70
    const circumference = 2 * Math.PI * radius
    let offsetAcc = 0

    return values.map((v) => {
      const pct = sum > 0 ? Math.round((v.count / sum) * 100) : 0
      const segLen = sum > 0 ? (v.count / sum) * circumference : 0
      const dashArray = `${segLen} ${circumference - segLen}`
      const dashOffset = -offsetAcc
      offsetAcc += segLen
      return { ...v, pct, radius, dashArray, dashOffset }
    })
  }, [stats])

  // Line chart geometry
  const lineChart = useMemo(() => {
    const width = 640
    const height = 200
    const padX = 36
    const padY = 20
    const innerW = width - padX * 2
    const innerH = height - padY * 2
    const maxVal = Math.max(
      1,
      ...trends.map((pt) => Math.max(pt.received || 0, pt.resolved || 0))
    )

    const toPoints = (key) => {
      if (trends.length === 0) return ''
      return trends
        .map((pt, idx) => {
          const x =
            trends.length === 1
              ? padX + innerW / 2
              : padX + (idx / (trends.length - 1)) * innerW
          const y = padY + innerH - ((pt[key] || 0) / maxVal) * innerH
          return `${x.toFixed(1)},${y.toFixed(1)}`
        })
        .join(' ')
    }

    return {
      width,
      height,
      padX,
      padY,
      innerW,
      innerH,
      maxVal,
      receivedPoints: toPoints('received'),
      resolvedPoints: toPoints('resolved'),
    }
  }, [trends])

  const maxCatCount = Math.max(
    1,
    ...(categoryData.categories || []).map((c) => c.total || 0)
  )
  const totalForRatio = Math.max(1, stats.resolved + stats.pending)
  const resolvedRatioPct = Math.round((stats.resolved / totalForRatio) * 100)

  return (
    <div className="dash-shell">
      <header className="dash-topbar">
        <div className="dash-topbar-left">
          <button type="button" className="nav-brand nav-brand-btn" onClick={onNavigateHome}>
            <span className="brand-mark" aria-hidden="true">JM</span>
            <span className="brand-name">JanMitra</span>
          </button>
          <span className="dash-portal-tag">HOD Analytics Dashboard</span>
          {hod?.department && (
            <span className="dash-mode-badge">{hod.department}</span>
          )}
        </div>

        <div className="dash-topbar-right">
          <span style={{ fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
            {hod?.name} ({hod?.uid})
          </span>
          <button type="button" className="dash-home-link" onClick={handleLogoutClick}>
            Logout
          </button>
        </div>
      </header>

      <main className="hod-main">
        <section className="dash-card hod-header-card">
          <div>
            <h1 className="off-header-title">
              Department Analytics — {hod?.department || 'Department'}
            </h1>
            <p className="off-header-meta">
              {hod?.name} · {hod?.designation}
              {hod?.assigned_area ? ` · ${hod.assigned_area}` : ''}
            </p>
          </div>
          <div className="hod-header-kpis">
            <span className="hod-kpi-pill">
              Resolution: {stats.resolution_rate}%
            </span>
            <span className="hod-kpi-pill">
              Avg Time: {formatAvgResolution(stats.avg_resolution_hours)}
            </span>
            <span className="hod-kpi-pill hod-kpi-pill-warn">
              Escalated: {stats.escalated_count}
            </span>
          </div>
        </section>

        {errorMessage && (
          <div className="auth-status auth-status-error" role="alert">
            {errorMessage}
          </div>
        )}

        <section className="off-stats-grid" aria-label="HOD overview statistics">
          <button
            type="button"
            className={`off-stat-card${statusFilter === '' ? ' off-stat-card-active' : ''}`}
            style={{ '--stat-accent': '#1b5e20' }}
            onClick={() => handleStatusSegmentClick('')}
          >
            <div className="off-stat-top">
              <span className="off-stat-label">Total Grievances</span>
              <span className="off-stat-count">{stats.total}</span>
            </div>
            <span className="off-stat-hint">All department records</span>
          </button>

          <button
            type="button"
            className={`off-stat-card${statusFilter === 'submitted' ? ' off-stat-card-active' : ''}`}
            style={{ '--stat-accent': '#b45309' }}
            onClick={() => handleStatusSegmentClick('submitted')}
          >
            <div className="off-stat-top">
              <span className="off-stat-label">Submitted / Pending</span>
              <span className="off-stat-count">{stats.submitted}</span>
            </div>
            <span className="off-stat-hint">Click to filter table</span>
          </button>

          <button
            type="button"
            className={`off-stat-card${statusFilter === 'in_progress' ? ' off-stat-card-active' : ''}`}
            style={{ '--stat-accent': '#0369a1' }}
            onClick={() => handleStatusSegmentClick('in_progress')}
          >
            <div className="off-stat-top">
              <span className="off-stat-label">In Progress Grievances</span>
              <span className="off-stat-count">{stats.in_progress}</span>
            </div>
            <span className="off-stat-hint">Click to filter table</span>
          </button>

          <button
            type="button"
            className={`off-stat-card${statusFilter === 'resolved' ? ' off-stat-card-active' : ''}`}
            style={{ '--stat-accent': '#15803d' }}
            onClick={() => handleStatusSegmentClick('resolved')}
          >
            <div className="off-stat-top">
              <span className="off-stat-label">Resolved Grievances</span>
              <span className="off-stat-count">{stats.resolved}</span>
            </div>
            <span className="off-stat-hint">Resolution rate: {stats.resolution_rate}%</span>
          </button>
        </section>

        {loading ? (
          <div className="dash-card">Loading departmental analytics from Supabase...</div>
        ) : (
          <>
            {/* SECTION 1: GOVERNMENT OFFICIALS */}
            <section className="dash-card" aria-label="Government Officials">
              {!selectedOfficialId ? (
                <>
                  <div className="off-table-head">
                    <div>
                      <h2 className="off-section-title" style={{ marginBottom: '0.2rem' }}>
                        Government Officials ({officialPerf.length})
                      </h2>
                      <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                        Registered government officials in {hod?.department}. Click an official to inspect individual grievance performance.
                      </p>
                    </div>
                  </div>

                  {officialPerf.length === 0 ? (
                    <p style={{ color: 'var(--color-text-secondary)', margin: 0 }}>
                      No registered government officials found in {hod?.department}.
                    </p>
                  ) : (
                    <div className="off-table-wrap">
                      <table className="off-table">
                        <thead>
                          <tr>
                            <th>Full Name</th>
                            <th>Government UID</th>
                            <th>Designation</th>
                            <th>Department</th>
                            <th>Assigned Ward / Area</th>
                            <th>Account Status</th>
                            <th>Total Handled</th>
                            <th>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {officialPerf.map((off) => (
                            <tr
                              key={off.id}
                              onClick={() => handleOpenOfficialDetail(off.id)}
                            >
                              <td>
                                <button
                                  type="button"
                                  className="auth-inline-link"
                                  style={{ fontWeight: 700, textAlign: 'left' }}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    handleOpenOfficialDetail(off.id)
                                  }}
                                >
                                  {off.name}
                                </button>
                              </td>
                              <td style={{ fontWeight: 600 }}>{off.uid}</td>
                              <td>{off.designation}</td>
                              <td>{hod?.department}</td>
                              <td>{off.assigned_area || 'All Department Areas'}</td>
                              <td>
                                <span
                                  className={`off-worker-badge ${
                                    off.is_active
                                      ? 'off-worker-badge-available'
                                      : 'off-worker-badge-inactive'
                                  }`}
                                >
                                  {off.is_active ? 'Active' : 'Inactive'}
                                </span>
                              </td>
                              <td style={{ fontWeight: 700, textAlign: 'center' }}>
                                {off.assigned}
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="off-view-btn"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    handleOpenOfficialDetail(off.id)
                                  }}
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
                </>
              ) : (
                <div>
                  <div className="off-table-head">
                    <div>
                      <h2 className="off-section-title" style={{ marginBottom: '0.2rem' }}>
                        Official Performance — {officialDetail?.official?.name || 'Loading...'}
                      </h2>
                      {officialDetail?.official && (
                        <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--color-text-secondary)' }}>
                          UID: {officialDetail.official.uid} · {officialDetail.official.designation} ·{' '}
                          {officialDetail.official.department}
                          {officialDetail.official.assigned_area
                            ? ` · ${officialDetail.official.assigned_area}`
                            : ''}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      className="dash-home-link"
                      onClick={handleBackToOfficials}
                    >
                      &larr; Back to Officials
                    </button>
                  </div>

                  {officialDetailError && (
                    <div className="auth-status auth-status-error" role="alert">
                      {officialDetailError}
                    </div>
                  )}

                  {officialDetailLoading ? (
                    <p style={{ color: 'var(--color-text-secondary)' }}>
                      Loading official performance statistics...
                    </p>
                  ) : officialDetail ? (
                    <>
                      <div className="off-stats-grid" style={{ marginBottom: '1rem' }}>
                        <div className="off-stat-card off-worker-stat" style={{ '--stat-accent': '#1b5e20' }}>
                          <div className="off-stat-top">
                            <span className="off-stat-label">Total Assigned</span>
                            <span className="off-stat-count">{officialDetail.statistics.total}</span>
                          </div>
                          <span className="off-stat-hint">
                            Resolution rate: {officialDetail.statistics.resolution_rate}%
                          </span>
                        </div>
                        <div className="off-stat-card off-worker-stat" style={{ '--stat-accent': '#b45309' }}>
                          <div className="off-stat-top">
                            <span className="off-stat-label">Submitted / Pending</span>
                            <span className="off-stat-count">{officialDetail.statistics.submitted}</span>
                          </div>
                          <span className="off-stat-hint">
                            Assigned stage: {officialDetail.statistics.assigned}
                          </span>
                        </div>
                        <div className="off-stat-card off-worker-stat" style={{ '--stat-accent': '#0369a1' }}>
                          <div className="off-stat-top">
                            <span className="off-stat-label">In Progress</span>
                            <span className="off-stat-count">{officialDetail.statistics.in_progress}</span>
                          </div>
                          <span className="off-stat-hint">
                            Overdue (&gt;7d): {officialDetail.statistics.overdue_count}
                          </span>
                        </div>
                        <div className="off-stat-card off-worker-stat" style={{ '--stat-accent': '#15803d' }}>
                          <div className="off-stat-top">
                            <span className="off-stat-label">Resolved</span>
                            <span className="off-stat-count">{officialDetail.statistics.resolved}</span>
                          </div>
                          <span className="off-stat-hint">
                            Avg time: {formatAvgResolution(officialDetail.statistics.avg_resolution_hours)}
                          </span>
                        </div>
                      </div>

                      <div className="off-bar-chart" style={{ marginBottom: '1.25rem' }}>
                        {[
                          { label: 'Submitted', val: officialDetail.statistics.submitted, color: '#b45309' },
                          { label: 'Assigned', val: officialDetail.statistics.assigned, color: '#6d28d9' },
                          { label: 'In Progress', val: officialDetail.statistics.in_progress, color: '#0369a1' },
                          { label: 'Resolved', val: officialDetail.statistics.resolved, color: '#1b5e20' },
                        ].map((row) => {
                          const maxOff = Math.max(1, officialDetail.statistics.total)
                          return (
                            <div key={row.label} className="off-bar-row">
                              <span className="off-bar-label">{row.label}</span>
                              <div className="off-bar-track">
                                <div
                                  className="off-bar-fill"
                                  style={{
                                    width: `${row.val > 0 ? Math.max((row.val / maxOff) * 100, 6) : 0}%`,
                                    backgroundColor: row.color,
                                  }}
                                />
                              </div>
                              <span className="off-bar-value">{row.val}</span>
                            </div>
                          )
                        })}
                      </div>

                      <div className="off-table-head">
                        <h3 style={{ margin: 0, fontSize: '1rem', color: 'var(--color-primary-dark)' }}>
                          Assigned Grievance Records ({filteredOfficialComplaints.length})
                        </h3>
                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                          <input
                            type="search"
                            className="auth-input"
                            style={{ width: '210px', padding: '0.38rem 0.65rem' }}
                            placeholder="Search ID or title..."
                            value={officialSearchQuery}
                            onChange={(e) => setOfficialSearchQuery(e.target.value)}
                          />
                          {['', 'submitted', 'assigned', 'in_progress', 'resolved'].map((st) => (
                            <button
                              key={st || 'all'}
                              type="button"
                              className={`off-filter-pill${officialStatusFilter === st ? ' off-filter-pill-active' : ''}`}
                              onClick={() => setOfficialStatusFilter(st)}
                            >
                              {st ? st.replace('_', ' ') : 'All'}
                            </button>
                          ))}
                        </div>
                      </div>

                      {filteredOfficialComplaints.length === 0 ? (
                        <p style={{ color: 'var(--color-text-secondary)', margin: 0 }}>
                          No grievance records assigned to {officialDetail.official.name}.
                        </p>
                      ) : (
                        <div className="off-table-wrap">
                          <table className="off-table">
                            <thead>
                              <tr>
                                <th>Grievance ID</th>
                                <th>Title</th>
                                <th>Category</th>
                                <th>Citizen</th>
                                <th>Submitted</th>
                                <th>Status</th>
                                <th>Priority</th>
                                <th>Assigned</th>
                                <th>Resolved</th>
                                <th>Action</th>
                              </tr>
                            </thead>
                            <tbody>
                              {filteredOfficialComplaints.map((c) => (
                                <tr key={c.id} onClick={() => setSelectedComplaint(c)}>
                                  <td style={{ fontWeight: 700, color: 'var(--color-primary-dark)' }}>{c.tracking_id}</td>
                                  <td style={{ fontWeight: 600 }}>{c.title}</td>
                                  <td>{c.category || c.department_name}</td>
                                  <td>{c.citizen_name}</td>
                                  <td>{new Date(c.created_at).toLocaleDateString()}</td>
                                  <td><StatusBadge status={c.status} /></td>
                                  <td style={{ textTransform: 'uppercase', fontSize: '0.78rem' }}>{c.priority}</td>
                                  <td>{c.assigned_at ? new Date(c.assigned_at).toLocaleDateString() : '—'}</td>
                                  <td>{c.resolved_at ? new Date(c.resolved_at).toLocaleDateString() : '—'}</td>
                                  <td>
                                    <button
                                      type="button"
                                      className="off-view-btn"
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        setSelectedComplaint(c)
                                      }}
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
                    </>
                  ) : null}
                </div>
              )}
            </section>

            {/* SECTION 2: CITY-WIDE CATEGORY ANALYSIS */}
            <section className="dash-card" aria-label="City-Wide Category Analysis">
              <div className="off-table-head">
                <div>
                  <h2 className="off-section-title" style={{ marginBottom: '0.2rem' }}>
                    City-Wide Category Analysis ({categoryData.total} total)
                  </h2>
                  <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                    Click any category bar to inspect its grievance records.
                  </p>
                </div>

                <div className="hod-trend-controls">
                  {CATEGORY_RANGES.map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      className={`off-filter-pill${categoryRange === r.key ? ' off-filter-pill-active' : ''}`}
                      onClick={() => setCategoryRange(r.key)}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              {categoryRange === 'custom' && (
                <div className="hod-date-inputs" style={{ marginBottom: '0.9rem' }}>
                  <label htmlFor="cat-from-date" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                    From:
                  </label>
                  <input
                    id="cat-from-date"
                    type="date"
                    className="auth-input"
                    style={{ width: 'auto', padding: '0.35rem 0.6rem' }}
                    value={categoryFrom}
                    onChange={(e) => setCategoryFrom(e.target.value)}
                  />
                  <label htmlFor="cat-to-date" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                    To:
                  </label>
                  <input
                    id="cat-to-date"
                    type="date"
                    className="auth-input"
                    style={{ width: 'auto', padding: '0.35rem 0.6rem' }}
                    value={categoryTo}
                    onChange={(e) => setCategoryTo(e.target.value)}
                  />
                </div>
              )}

              {categoryLoading ? (
                <p style={{ color: 'var(--color-text-secondary)' }}>Loading category analytics...</p>
              ) : (
                <div className="off-bar-chart">
                  {(categoryData.categories || []).map((cat) => {
                    const isSelected = selectedCategoryName === cat.category
                    return (
                      <button
                        key={cat.category}
                        type="button"
                        onClick={() =>
                          setSelectedCategoryName((prev) =>
                            prev === cat.category ? '' : cat.category
                          )
                        }
                        style={{
                          appearance: 'none',
                          width: '100%',
                          textAlign: 'left',
                          padding: '0.5rem 0.65rem',
                          borderRadius: '0.5rem',
                          border: isSelected
                            ? '1.5px solid var(--color-primary)'
                            : '1px solid var(--color-border)',
                          background: isSelected
                            ? 'var(--color-surface-soft)'
                            : 'var(--color-surface)',
                          cursor: 'pointer',
                        }}
                      >
                        <div className="off-bar-row" style={{ gridTemplateColumns: '190px 1fr 180px' }}>
                          <span className="off-bar-label">{cat.category}</span>
                          <div className="off-bar-track">
                            <div
                              className="off-bar-fill"
                              style={{
                                width: `${cat.total > 0 ? Math.max((cat.total / maxCatCount) * 100, 5) : 0}%`,
                                backgroundColor: '#1b5e20',
                              }}
                            />
                          </div>
                          <span className="off-bar-value" style={{ fontSize: '0.8rem' }}>
                            {cat.total} ({cat.percentage}%) · R:{cat.resolved} / P:{cat.pending}
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}

              {selectedCategoryObj && (
                <div style={{ marginTop: '1.25rem', borderTop: '1px solid var(--color-border)', paddingTop: '1rem' }}>
                  <div className="off-table-head">
                    <h3 style={{ margin: 0, fontSize: '1rem', color: 'var(--color-primary-dark)' }}>
                      {selectedCategoryObj.category} — Grievance Records ({selectedCategoryObj.complaints.length})
                    </h3>
                    <button
                      type="button"
                      className="off-filter-pill"
                      onClick={() => setSelectedCategoryName('')}
                    >
                      Close Category Drill-down ×
                    </button>
                  </div>

                  {selectedCategoryObj.complaints.length === 0 ? (
                    <p style={{ color: 'var(--color-text-secondary)', margin: 0 }}>
                      No grievances reported under {selectedCategoryObj.category} for this date range.
                    </p>
                  ) : (
                    <div className="off-table-wrap">
                      <table className="off-table">
                        <thead>
                          <tr>
                            <th>Grievance ID</th>
                            <th>Title</th>
                            <th>Citizen Name</th>
                            <th>Location</th>
                            <th>Submitted</th>
                            <th>Status</th>
                            <th>Assigned Official</th>
                            <th>Priority</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedCategoryObj.complaints.map((c) => (
                            <tr key={c.id} onClick={() => setSelectedComplaint(c)}>
                              <td style={{ fontWeight: 700, color: 'var(--color-primary-dark)' }}>{c.tracking_id}</td>
                              <td style={{ fontWeight: 600 }}>{c.title}</td>
                              <td>{c.citizen_name}</td>
                              <td style={{ fontSize: '0.8rem' }}>
                                {c.latitude != null && c.longitude != null
                                  ? `${Number(c.latitude).toFixed(3)}, ${Number(c.longitude).toFixed(3)}`
                                  : 'Not provided'}
                              </td>
                              <td>{new Date(c.created_at).toLocaleDateString()}</td>
                              <td><StatusBadge status={c.status} /></td>
                              <td>{c.assigned_official || 'Unassigned'}</td>
                              <td style={{ textTransform: 'uppercase', fontSize: '0.78rem' }}>{c.priority}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Status Doughnut & Resolution Performance */}
            <section className="hod-charts-row">
              <div className="dash-card">
                <h2 className="off-section-title">Grievances by Status</h2>
                <div className="hod-doughnut-wrap">
                  <svg
                    viewBox="0 0 180 180"
                    className="hod-doughnut-svg"
                    role="img"
                    aria-label="Grievances by status doughnut chart"
                  >
                    <circle cx="90" cy="90" r="70" fill="none" stroke="#e5efe7" strokeWidth="24" />
                    {doughnutSegments.map((seg) =>
                      seg.count > 0 ? (
                        <circle
                          key={seg.key}
                          cx="90"
                          cy="90"
                          r={seg.radius}
                          fill="none"
                          stroke={seg.color}
                          strokeWidth={statusFilter === seg.key ? 28 : 24}
                          strokeDasharray={seg.dashArray}
                          strokeDashoffset={seg.dashOffset}
                          transform="rotate(-90 90 90)"
                          className="hod-doughnut-segment"
                          onClick={() => handleStatusSegmentClick(seg.key)}
                        >
                          <title>{seg.label}: {seg.count} ({seg.pct}%)</title>
                        </circle>
                      ) : null
                    )}
                    <text x="90" y="86" textAnchor="middle" fontSize="22" fontWeight="800" fill="#1b5e20">
                      {stats.total}
                    </text>
                    <text x="90" y="105" textAnchor="middle" fontSize="11" fontWeight="600" fill="#4b6352">
                      Total
                    </text>
                  </svg>

                  <div className="hod-doughnut-legend">
                    {doughnutSegments.map((seg) => {
                      const isActive = statusFilter === seg.key
                      return (
                        <button
                          key={seg.key}
                          type="button"
                          className={`hod-legend-btn${isActive ? ' hod-legend-btn-active' : ''}`}
                          onClick={() => handleStatusSegmentClick(seg.key)}
                        >
                          <span className="hod-legend-left">
                            <span className="hod-legend-dot" style={{ backgroundColor: seg.color }} />
                            {seg.label}
                          </span>
                          <span><strong>{seg.count}</strong> ({seg.pct}%)</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>

              <div className="dash-card off-summary-panel">
                <h2 className="off-section-title" style={{ marginBottom: '0.2rem' }}>
                  Resolution Performance
                </h2>
                <div className="off-summary-metric">
                  <span className="off-summary-metric-label">Resolution Percentage</span>
                  <span className="off-summary-metric-val">{stats.resolution_rate}%</span>
                </div>
                <div className="off-summary-metric" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', fontWeight: 600 }}>
                    <span>Resolved ({stats.resolved}) vs Pending ({stats.pending})</span>
                    <span>{resolvedRatioPct}% resolved</span>
                  </div>
                  <div className="hod-ratio-bar">
                    <div className="hod-ratio-resolved" style={{ width: `${resolvedRatioPct}%` }} />
                    <div className="hod-ratio-pending" style={{ width: `${100 - resolvedRatioPct}%` }} />
                  </div>
                </div>
                <div className="off-summary-metric">
                  <span className="off-summary-metric-label">Average Resolution Time</span>
                  <span className="off-summary-metric-val">
                    {formatAvgResolution(stats.avg_resolution_hours)}
                  </span>
                </div>
                <div className="off-summary-metric">
                  <span className="off-summary-metric-label">Overdue (&gt; 7 days) / Escalated</span>
                  <span className="off-summary-metric-val" style={{ color: '#b91c1c' }}>
                    {stats.overdue_count} / {stats.escalated_count}
                  </span>
                </div>
              </div>
            </section>

            {/* Grievance Trends Over Time */}
            <section className="dash-card">
              <div className="off-table-head">
                <h2 className="off-section-title" style={{ marginBottom: 0 }}>
                  Grievance Trends Over Time
                </h2>
                <div className="hod-trend-controls">
                  {TREND_RANGES.map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      className={`off-filter-pill${trendRange === r.key ? ' off-filter-pill-active' : ''}`}
                      onClick={() => setTrendRange(r.key)}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              {trendRange === 'custom' && (
                <div className="hod-date-inputs" style={{ marginBottom: '0.85rem' }}>
                  <label htmlFor="hod-from-date" style={{ fontSize: '0.84rem', fontWeight: 600 }}>From:</label>
                  <input
                    id="hod-from-date"
                    type="date"
                    className="auth-input"
                    style={{ width: 'auto', padding: '0.35rem 0.6rem' }}
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                  />
                  <label htmlFor="hod-to-date" style={{ fontSize: '0.84rem', fontWeight: 600 }}>To:</label>
                  <input
                    id="hod-to-date"
                    type="date"
                    className="auth-input"
                    style={{ width: 'auto', padding: '0.35rem 0.6rem' }}
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                  />
                </div>
              )}

              <div className="hod-line-chart-wrap">
                <svg viewBox={`0 0 ${lineChart.width} ${lineChart.height}`} className="hod-line-svg" role="img" aria-label="Grievance trends line chart">
                  {[0, 0.5, 1].map((frac) => {
                    const y = lineChart.padY + lineChart.innerH * (1 - frac)
                    return (
                      <g key={frac}>
                        <line x1={lineChart.padX} y1={y} x2={lineChart.width - lineChart.padX} y2={y} stroke="#e2ece5" strokeDasharray="4 4" />
                        <text x={lineChart.padX - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#5b7061">
                          {Math.round(lineChart.maxVal * frac)}
                        </text>
                      </g>
                    )
                  })}
                  {lineChart.receivedPoints && <polyline fill="none" stroke="#0369a1" strokeWidth="2.5" points={lineChart.receivedPoints} />}
                  {lineChart.resolvedPoints && <polyline fill="none" stroke="#1b5e20" strokeWidth="2.5" points={lineChart.resolvedPoints} />}
                  {trends.length > 0 && (
                    <>
                      <text x={lineChart.padX} y={lineChart.height - 2} fontSize="10" fill="#5b7061">{trends[0].label}</text>
                      <text x={lineChart.width - lineChart.padX} y={lineChart.height - 2} textAnchor="end" fontSize="10" fill="#5b7061">{trends[trends.length - 1].label}</text>
                    </>
                  )}
                </svg>
              </div>
            </section>

            {/* Recent Grievances Table */}
            <section className="dash-card" ref={tableSectionRef}>
              <div className="off-table-head">
                <div>
                  <h2 className="off-section-title" style={{ marginBottom: '0.2rem' }}>
                    Recent Grievances ({filteredComplaints.length})
                  </h2>
                  <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                    {statusFilter ? `Filtered by status: ${statusFilter.replace('_', ' ')}` : `All grievances in ${hod?.department}`}
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    type="search"
                    className="auth-input"
                    style={{ width: '230px', padding: '0.42rem 0.7rem' }}
                    placeholder="Search ID, title, official..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    aria-label="Search department grievances"
                  />
                  {statusFilter && (
                    <button type="button" className="off-filter-pill off-filter-pill-active" onClick={() => setStatusFilter('')}>
                      Clear Filter ({statusFilter.replace('_', ' ')}) ×
                    </button>
                  )}
                </div>
              </div>

              {filteredComplaints.length === 0 ? (
                <p style={{ color: 'var(--color-text-secondary)', margin: 0 }}>
                  No grievances match the current search or filter.
                </p>
              ) : (
                <div className="off-table-wrap">
                  <table className="off-table">
                    <thead>
                      <tr>
                        <th>Grievance ID</th>
                        <th>Title</th>
                        <th>Category</th>
                        <th>Assigned Official</th>
                        <th>Submission Date</th>
                        <th>Status</th>
                        <th>Priority</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredComplaints.map((item) => {
                        const priority = String(item.priority || 'medium').toLowerCase()
                        return (
                          <tr key={item.id} onClick={() => setSelectedComplaint(item)}>
                            <td style={{ fontWeight: 700, color: 'var(--color-primary-dark)', whiteSpace: 'nowrap' }}>{item.tracking_id}</td>
                            <td style={{ fontWeight: 600 }}>{item.title}</td>
                            <td>{item.category || item.department_name}</td>
                            <td>{item.assigned_official || 'Unassigned'}</td>
                            <td style={{ whiteSpace: 'nowrap' }}>{new Date(item.created_at).toLocaleDateString()}</td>
                            <td><StatusBadge status={item.status} /></td>
                            <td><span className={`off-priority-pill off-priority-${priority}`}>{priority}</span></td>
                            <td>
                              <button
                                type="button"
                                className="off-view-btn"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setSelectedComplaint(item)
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
          </>
        )}
      </main>

      {selectedComplaint && (
        <div
          className="off-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="hod-modal-title"
          onClick={() => setSelectedComplaint(null)}
        >
          <div className="off-modal" onClick={(e) => e.stopPropagation()}>
            <div className="off-modal-head">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.3rem' }}>
                  <strong style={{ color: 'var(--color-primary-dark)' }}>{selectedComplaint.tracking_id}</strong>
                  <StatusBadge status={selectedComplaint.status} />
                </div>
                <h2 id="hod-modal-title" style={{ margin: 0, fontSize: '1.2rem' }}>{selectedComplaint.title}</h2>
              </div>
              <button type="button" className="off-modal-close" onClick={() => setSelectedComplaint(null)}>Close</button>
            </div>

            <dl className="off-detail-grid">
              <div className="off-detail-item"><dt>Citizen</dt><dd>{selectedComplaint.citizen_name || 'Citizen'}</dd></div>
              <div className="off-detail-item"><dt>Assigned Official</dt><dd>{selectedComplaint.assigned_official || 'Unassigned'}</dd></div>
              <div className="off-detail-item"><dt>Category</dt><dd>{selectedComplaint.category || selectedComplaint.department_name}</dd></div>
              <div className="off-detail-item"><dt>Priority</dt><dd style={{ textTransform: 'uppercase' }}>{selectedComplaint.priority || 'medium'}</dd></div>
            </dl>

            <p style={{ margin: '0 0 0.75rem', color: 'var(--color-text)' }}>{selectedComplaint.description}</p>

            {selectedComplaint.resolution && (
              <div style={{ padding: '0.85rem', borderRadius: '0.6rem', background: '#eef8f0', border: '1px solid #b7dfc0' }}>
                <strong style={{ color: '#1b5e20' }}>Resolution Summary</strong>
                <p style={{ margin: '0.35rem 0 0', fontSize: '0.9rem' }}>
                  {selectedComplaint.resolution.resolution_description}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default HodDashboard
