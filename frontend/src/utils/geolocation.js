const NOMINATIM_REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse'
const GEOLOCATION_TIMEOUT_MS = 12000
const REVERSE_GEOCODE_TIMEOUT_MS = 10000

export function getGeolocationErrorMessage(error) {
  if (!error) {
    return 'Unable to detect your location. Please enter the location details manually.'
  }

  switch (error.code) {
    case 1: // PERMISSION_DENIED
      return 'Location permission was denied. Please allow location access in your browser settings or enter your address manually below.'
    case 2: // POSITION_UNAVAILABLE
      return 'Your location is currently unavailable. Please check that location services (GPS/Wi-Fi) are enabled or enter your address manually.'
    case 3: // TIMEOUT
      return 'Location detection timed out. Please try again or enter your address manually below.'
    default:
      return 'Could not detect your location automatically. Please enter your location details manually below.'
  }
}

export function requestCurrentPosition() {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject({
        code: 'UNSUPPORTED',
        message:
          'Geolocation is not supported by this browser. Please enter your location details manually below.',
      })
      return
    }

    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: GEOLOCATION_TIMEOUT_MS,
      maximumAge: 0,
    })
  })
}

export function parseNominatimAddress(data) {
  const addr = data?.address || {}

  const state = addr.state || addr.region || ''
  const district = addr.state_district || addr.county || addr.district || ''
  const city =
    addr.city ||
    addr.town ||
    addr.village ||
    addr.municipality ||
    addr.city_district ||
    addr.suburb ||
    ''

  const streetParts = [
    addr.house_number,
    addr.road,
    addr.neighbourhood || addr.residential,
    addr.suburb,
    addr.postcode,
  ].filter(Boolean)

  const readableAddress =
    typeof data?.display_name === 'string' && data.display_name.trim()
      ? data.display_name.trim()
      : streetParts.join(', ')

  return {
    state: state.trim(),
    district: district.trim(),
    city: city.trim(),
    address: readableAddress,
  }
}

// Uses OpenStreetMap Nominatim (free public reverse-geocoding service; no API key required).
// Only invoked on explicit user button click — never called automatically or in loops.
export async function reverseGeocodeCoordinates(latitude, longitude, { signal } = {}) {
  const params = new URLSearchParams({
    format: 'jsonv2',
    lat: String(latitude),
    lon: String(longitude),
    addressdetails: '1',
  })

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), REVERSE_GEOCODE_TIMEOUT_MS)

  const handleExternalAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timeoutId)
      throw new DOMException('Aborted', 'AbortError')
    }
    signal.addEventListener('abort', handleExternalAbort, { once: true })
  }

  try {
    const response = await fetch(`${NOMINATIM_REVERSE_URL}?${params.toString()}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: controller.signal,
    })

    if (!response.ok) {
      throw new Error(`Reverse-geocoding service responded with status ${response.status}.`)
    }

    const data = await response.json()
    return parseNominatimAddress(data)
  } finally {
    clearTimeout(timeoutId)
    if (signal) {
      signal.removeEventListener('abort', handleExternalAbort)
    }
  }
}
