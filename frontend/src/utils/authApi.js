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
