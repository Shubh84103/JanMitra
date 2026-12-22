const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000'
).replace(/\/+$/, '')

const ACCESS_TOKEN_KEY = 'janmitra_access_token'
const USER_KEY = 'janmitra_user'
const DEMO_GRIEVANCES_PREFIX = 'janmitra_demo_grievances_'

const STATUS_TO_UI = {
  submitted: 'Submitted',
  classified: 'Under Review',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  closed: 'Resolved',
  rejected: 'Rejected',
}

export function mapBackendStatusToUi(status) {
  const key = String(status || 'submitted').toLowerCase()
  return STATUS_TO_UI[key] || 'Submitted'
}

function formatDateYmd(isoString) {
  if (!isoString) return new Date().toISOString().slice(0, 10)
  return String(isoString).slice(0, 10)
}

function generateClientTrackingId() {
  const bytes = new Uint8Array(4)
  crypto.getRandomValues(bytes)
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
  return `JM-${new Date().getUTCFullYear()}-${hex}`
}

export function mapComplaintToUi(complaint, history = []) {
  const trackingId =
    complaint.tracking_id ||
    `JM-${new Date(complaint.created_at || Date.now()).getUTCFullYear()}-${String(complaint.id || '')
      .replace(/-/g, '')
      .slice(0, 8)
      .toUpperCase()}`

  const updates =
    Array.isArray(history) && history.length > 0
      ? history.map((h) => ({
          date: formatDateYmd(h.created_at),
          status: mapBackendStatusToUi(h.new_status),
          note: h.remarks || `Status updated to ${mapBackendStatusToUi(h.new_status)}`,
        }))
      : [
          {
            date: formatDateYmd(complaint.created_at),
            status: mapBackendStatusToUi(complaint.status),
            note: 'Grievance registered.',
          },
        ]

  const resolution = complaint.resolution
    ? {
        actionTaken: complaint.resolution.action_taken || null,
        description: complaint.resolution.resolution_description || null,
        afterPhotoUrl: complaint.resolution.after_photo_url || null,
        resolvedDate: complaint.resolution.resolved_at
          ? formatDateYmd(complaint.resolution.resolved_at)
          : null,
        department: complaint.resolution.department_name || complaint.category || null,
        verificationStatus: complaint.resolution.verification_status || 'verified',
      }
    : null

  return {
    id: trackingId,
    dbId: complaint.id,
    title: complaint.title,
    category: complaint.category || 'Other',
    status: mapBackendStatusToUi(complaint.status),
    rawStatus: complaint.status,
    submittedDate: formatDateYmd(complaint.created_at),
    description: complaint.description,
    beforePhotoUrl: complaint.before_photo_url || null,
    resolution,
    state: complaint.state || '',
    district: complaint.district || '',
    city: complaint.city || '',
    address: complaint.address || '',
    updates,
  }
}

function getDemoStorageKey() {
  try {
    const raw = sessionStorage.getItem(USER_KEY)
    const user = raw ? JSON.parse(raw) : null
    const id = user?.id || user?.phone || user?.email || 'guest'
    return `${DEMO_GRIEVANCES_PREFIX}${id}`
  } catch {
    return `${DEMO_GRIEVANCES_PREFIX}guest`
  }
}

function readDemoGrievances() {
  try {
    const raw = localStorage.getItem(getDemoStorageKey())
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeDemoGrievances(list) {
  localStorage.setItem(getDemoStorageKey(), JSON.stringify(list))
}

export async function submitGrievanceRecord({
  title,
  description,
  category,
  state,
  district,
  city,
  address,
  latitude = null,
  longitude = null,
}) {
  const token = sessionStorage.getItem(ACCESS_TOKEN_KEY)

  if (!token) {
    // Demo-mode persistence when citizen signed in via demo 6-digit OTP
    const nowIso = new Date().toISOString()
    const trackingId = generateClientTrackingId()
    const record = {
      id: trackingId,
      dbId: trackingId,
      title: title.trim(),
      category: category || 'Other',
      status: 'Submitted',
      rawStatus: 'submitted',
      submittedDate: formatDateYmd(nowIso),
      description: description.trim(),
      state: state?.trim() || '',
      district: district?.trim() || '',
      city: city?.trim() || '',
      address: address?.trim() || '',
      updates: [
        {
          date: formatDateYmd(nowIso),
          status: 'Submitted',
          note: 'Grievance registered successfully.',
        },
      ],
    }

    const existing = readDemoGrievances()
    writeDemoGrievances([record, ...existing])
    return { ok: true, grievance: record, source: 'demo' }
  }

  let response
  try {
    response = await fetch(`${API_BASE_URL}/api/complaints`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        title: title.trim(),
        description: description.trim(),
        category: category || null,
        latitude,
        longitude,
        language: 'en',
      }),
    })
  } catch {
    return {
      ok: false,
      message: `Unable to reach the backend server at ${API_BASE_URL}. Please try again.`,
    }
  }

  let payload = {}
  try {
    payload = await response.json()
  } catch {
    payload = {}
  }

  if (!response.ok || !payload?.data?.complaint) {
    return {
      ok: false,
      message: payload?.message || `Failed to submit grievance (HTTP ${response.status}).`,
    }
  }

  const mapped = mapComplaintToUi(payload.data.complaint)
  mapped.state = state?.trim() || ''
  mapped.district = district?.trim() || ''
  mapped.city = city?.trim() || ''
  mapped.address = address?.trim() || ''
  return { ok: true, grievance: mapped, source: 'backend' }
}

export async function fetchMyGrievanceRecords() {
  const token = sessionStorage.getItem(ACCESS_TOKEN_KEY)
  if (!token) {
    return { ok: true, grievances: readDemoGrievances(), source: 'demo' }
  }

  try {
    const response = await fetch(`${API_BASE_URL}/api/complaints?page=1&limit=50`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) {
      return {
        ok: false,
        grievances: [],
        message: payload?.message || 'Failed to load your grievances.',
      }
    }
    const list = (payload?.data?.complaints || []).map((c) => mapComplaintToUi(c))
    return { ok: true, grievances: list, source: 'backend' }
  } catch {
    return {
      ok: false,
      grievances: [],
      message: 'Unable to reach the backend server to load grievances.',
    }
  }
}

export async function fetchGrievanceHistoryRecord(dbId) {
  const token = sessionStorage.getItem(ACCESS_TOKEN_KEY)
  if (!token || !dbId || String(dbId).startsWith('JM-')) {
    return { ok: true, history: null }
  }

  try {
    const response = await fetch(`${API_BASE_URL}/api/complaints/${dbId}/history`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) return { ok: false, history: null }
    return {
      ok: true,
      history: (payload?.data?.history || []).map((h) => ({
        date: formatDateYmd(h.created_at),
        status: mapBackendStatusToUi(h.new_status),
        note: h.remarks || `Status updated to ${mapBackendStatusToUi(h.new_status)}`,
      })),
    }
  } catch {
    return { ok: false, history: null }
  }
}

export async function trackGrievanceRecord(trackingId) {
  const token = sessionStorage.getItem(ACCESS_TOKEN_KEY)
  const normalized = String(trackingId || '').trim().toUpperCase()
  if (!normalized) {
    return { ok: false, message: 'Tracking ID is required.' }
  }

  if (!token) {
    const found = readDemoGrievances().find(
      (g) => String(g.id || '').toUpperCase() === normalized
    )
    if (!found) {
      return { ok: false, message: `No grievance found with tracking ID ${normalized}.` }
    }
    return { ok: true, grievance: found }
  }

  try {
    const response = await fetch(
      `${API_BASE_URL}/api/complaints/track/${encodeURIComponent(normalized)}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    )
    const payload = await response.json().catch(() => ({}))
    if (!response.ok || !payload?.data?.complaint) {
      return {
        ok: false,
        message: payload?.message || `No grievance found with tracking ID ${normalized}.`,
      }
    }
    return {
      ok: true,
      grievance: mapComplaintToUi(payload.data.complaint, payload.data.history || []),
    }
  } catch {
    return {
      ok: false,
      message: 'Unable to reach the backend server to track grievance.',
    }
  }
}
