const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(
  /\/+$/,
  ''
)

export const ANALYZE_ENDPOINT = `${API_BASE_URL}/api/grievances/analyze`

// Computes a local SHA-256 hex digest for attached photo reuse checks
// without uploading raw bytes to external AI services.
export async function computeFileSha256(file) {
  if (!file || typeof crypto === 'undefined' || !crypto.subtle) return null
  try {
    const buffer = await file.arrayBuffer()
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer)
    const bytes = new Uint8Array(hashBuffer)
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  } catch {
    return null
  }
}

// Calls the Node.js backend proxy (POST /api/grievances/analyze), which forwards
// server-to-server to the Python AI service (POST /api/ai/analyze).
export async function analyzeGrievanceText(
  {
    title,
    description,
    claimedCategory,
    latitude,
    longitude,
    city,
    imageMetadata,
    existingComplaints,
    duplicateThreshold,
    sessionToken,
  },
  { signal } = {}
) {
  const trimmedTitle = (title || '').trim()
  const trimmedDescription = (description || '').trim()

  const payload = {
    description: trimmedDescription || trimmedTitle,
  }
  if (trimmedTitle) payload.title = trimmedTitle
  if (claimedCategory) payload.claimed_category = claimedCategory
  if (typeof latitude === 'number' && Number.isFinite(latitude)) payload.latitude = latitude
  if (typeof longitude === 'number' && Number.isFinite(longitude)) payload.longitude = longitude
  if (city && city.trim()) payload.city = city.trim()
  if (imageMetadata) payload.image_metadata = imageMetadata
  if (Array.isArray(existingComplaints)) payload.existing_complaints = existingComplaints
  if (typeof duplicateThreshold === 'number') payload.duplicate_threshold = duplicateThreshold

  const headers = { 'Content-Type': 'application/json' }
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`
  }

  let response
  try {
    response = await fetch(ANALYZE_ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal,
    })
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { ok: false, aborted: true, code: 'ABORTED', message: '' }
    }
    return {
      ok: false,
      aborted: false,
      status: 0,
      code: 'BACKEND_UNREACHABLE',
      message: `Could not connect to ${ANALYZE_ENDPOINT}. Ensure the Node.js backend is running on port 5000.`,
    }
  }

  let data = {}
  try {
    data = await response.json()
  } catch {
    data = {}
  }

  if (!response.ok) {
    const fallbackMessage =
      response.status === 404
        ? `Endpoint not found (HTTP 404) at ${ANALYZE_ENDPOINT}.`
        : `AI verification request failed (HTTP ${response.status}).`
    return {
      ok: false,
      aborted: false,
      status: response.status,
      code: data.code || `HTTP_${response.status}`,
      message: data.message || fallbackMessage,
    }
  }

  return {
    ok: true,
    status: response.status,
    data,
  }
}

export async function followExistingGrievance({ complaintId, note, sessionToken }) {
  const endpoint = `${API_BASE_URL}/api/grievances/${encodeURIComponent(complaintId)}/follow`
  const headers = { 'Content-Type': 'application/json' }
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`
  }
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ note: note || '' }),
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      return { ok: false, status: response.status, code: data.code, message: data.message }
    }
    return { ok: true, status: response.status, data }
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'BACKEND_UNREACHABLE',
      message: 'Could not reach the backend server to follow this grievance.',
    }
  }
}

export async function fetchReviewQueue({ risk = '', duplicatesOnly = false, sessionToken }) {
  const params = new URLSearchParams()
  if (risk && risk !== 'All') params.set('risk', risk)
  if (duplicatesOnly) params.set('duplicates_only', 'true')
  const endpoint = `${API_BASE_URL}/api/grievances/review-queue${params.toString() ? `?${params.toString()}` : ''}`
  const headers = {}
  if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`
  try {
    const response = await fetch(endpoint, { method: 'GET', headers })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      return { ok: false, status: response.status, code: data.code, message: data.message }
    }
    return { ok: true, status: response.status, data }
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'BACKEND_UNREACHABLE',
      message: 'Could not reach backend review queue.',
    }
  }
}

export async function submitOfficialDecision({
  complaintId,
  decision,
  reason,
  linkedComplaintId,
  sessionToken,
}) {
  const endpoint = `${API_BASE_URL}/api/grievances/${encodeURIComponent(complaintId)}/decision`
  const headers = { 'Content-Type': 'application/json' }
  if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        decision,
        reason: reason || '',
        linked_complaint_id: linkedComplaintId || null,
      }),
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      return { ok: false, status: response.status, code: data.code, message: data.message }
    }
    return { ok: true, status: response.status, data }
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'BACKEND_UNREACHABLE',
      message: 'Could not reach backend to save official decision.',
    }
  }
}
