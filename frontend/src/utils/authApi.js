const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(
  /\/+$/,
  ''
)

async function postJson(path, body) {
  let response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'SERVER_UNREACHABLE',
      message: 'Unable to reach the backend server.',
    }
  }

  let data = {}
  try {
    data = await response.json()
  } catch {
    data = {}
  }

  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      code: data.code || 'INTERNAL_SERVER_ERROR',
      message: data.message || 'Request failed.',
      retryAfterSeconds:
        typeof data.retryAfterSeconds === 'number' ? data.retryAfterSeconds : undefined,
      attemptsRemaining:
        typeof data.attemptsRemaining === 'number' ? data.attemptsRemaining : undefined,
    }
  }

  return {
    ok: true,
    status: response.status,
    data,
  }
}

export function sendRegistrationOtp(phone) {
  return postJson('/api/auth/otp/send', {
    phone,
    purpose: 'register',
  })
}

export function verifyRegistrationOtp({ fullName, phone, email, otp, preferredLanguage }) {
  return postJson('/api/auth/register/verify-otp', {
    fullName,
    phone,
    email,
    otp,
    preferredLanguage,
  })
}

async function requestJson(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  let response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'SERVER_UNREACHABLE',
      message: 'Unable to reach the backend server. Please verify the backend is running.',
    }
  }

  let data = {}
  try {
    data = await response.json()
  } catch {
    data = {}
  }

  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      code: data.code || 'INTERNAL_SERVER_ERROR',
      message: data.message || 'Request failed.',
    }
  }

  return {
    ok: true,
    status: response.status,
    data,
  }
}

export function loginOfficialWithUid({ uid, password }) {
  return requestJson('/api/auth/official/login', {
    method: 'POST',
    body: { uid, password },
  })
}

export function loginHodWithUid({ uid, password }) {
  return requestJson('/api/auth/hod/login', {
    method: 'POST',
    body: { uid, password },
  })
}

export function logoutOfficialPortal(token) {
  return requestJson('/api/auth/official/logout', {
    method: 'POST',
    token,
  })
}

export function fetchOfficialComplaints(token, status = '') {
  const query = status ? `?status=${encodeURIComponent(status)}` : ''
  return requestJson(`/api/official/complaints${query}`, { token })
}

export function updateOfficialComplaintStatus(token, complaintId, payload) {
  return requestJson(`/api/official/complaints/${complaintId}/status`, {
    method: 'PATCH',
    token,
    body: payload,
  })
}

export function fetchHodDashboard(token, { range = '30d', from = '', to = '' } = {}) {
  const params = new URLSearchParams()
  if (range) params.set('range', range)
  if (from) params.set('from', from)
  if (to) params.set('to', to)
  const qs = params.toString()
  return requestJson(`/api/hod/dashboard${qs ? `?${qs}` : ''}`, { token })
}

export function fetchHodOfficialDetail(token, officialId) {
  return requestJson(`/api/hod/officials/${officialId}`, { token })
}

export function fetchHodCategoryAnalytics(token, { range = 'all', from = '', to = '' } = {}) {
  const params = new URLSearchParams()
  if (range) params.set('range', range)
  if (from) params.set('from', from)
  if (to) params.set('to', to)
  const qs = params.toString()
  return requestJson(`/api/hod/categories${qs ? `?${qs}` : ''}`, { token })
}

export function fetchOfficialWorkers(
  token,
  { search = '', designation = '', availability = '', area = '' } = {}
) {
  const params = new URLSearchParams()
  if (search) params.set('search', search)
  if (designation) params.set('designation', designation)
  if (availability) params.set('availability', availability)
  if (area) params.set('area', area)
  const qs = params.toString()
  return requestJson(`/api/official/workers${qs ? `?${qs}` : ''}`, { token })
}

export function updateOfficialWorkerAvailability(token, workerId, payload) {
  return requestJson(`/api/official/workers/${workerId}/availability`, {
    method: 'PATCH',
    token,
    body: payload,
  })
}

const OFFICIAL_SESSION_KEY = 'janmitra_official_session'

export function saveOfficialSession({ user, session }) {
  try {
    sessionStorage.setItem(
      OFFICIAL_SESSION_KEY,
      JSON.stringify({
        user,
        access_token: session?.access_token || '',
      })
    )
  } catch {
    // Ignore storage quota errors
  }
}

export function getOfficialSession() {
  try {
    const raw = sessionStorage.getItem(OFFICIAL_SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed?.access_token || !parsed?.user?.role) return null
    return parsed
  } catch {
    return null
  }
}

export function clearOfficialSession() {
  try {
    sessionStorage.removeItem(OFFICIAL_SESSION_KEY)
  } catch {
    // Ignore storage errors
  }
}
