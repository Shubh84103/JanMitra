const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000'
).replace(/\/+$/, '')

async function fetchJson(path) {
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      headers: { Accept: 'application/json' },
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) {
      return {
        ok: false,
        message: payload?.message || `Request failed (HTTP ${response.status}).`,
      }
    }
    return { ok: true, data: payload?.data || {} }
  } catch {
    return {
      ok: false,
      message: `Unable to reach the backend server at ${API_BASE_URL}.`,
    }
  }
}

export function fetchNearestSachivalayams({ lat, lng, limit = 5 }) {
  const params = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
    limit: String(limit),
  })
  return fetchJson(`/api/sachivalayams/nearest?${params.toString()}`)
}

export function searchSachivalayams({
  state = '',
  district = '',
  mandal = '',
  villageOrWard = '',
  search = '',
} = {}) {
  const params = new URLSearchParams()
  if (state) params.set('state', state)
  if (district) params.set('district', district)
  if (mandal) params.set('mandal', mandal)
  if (villageOrWard) params.set('village_or_ward', villageOrWard)
  if (search) params.set('search', search)
  const qs = params.toString()
  return fetchJson(`/api/sachivalayams${qs ? `?${qs}` : ''}`)
}

export function fetchSachivalayamOfficers(id) {
  return fetchJson(`/api/sachivalayams/${encodeURIComponent(id)}/officers`)
}
