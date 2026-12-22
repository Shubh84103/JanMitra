const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(
  /\/+$/,
  ''
)

export const ANALYZE_ENDPOINT = `${API_BASE_URL}/api/grievances/analyze`

// Calls the Node.js backend proxy (POST /api/grievances/analyze), which forwards
// server-to-server to the Python AI service (POST /api/ai/analyze).
export async function analyzeGrievanceText({ title, description }, { signal } = {}) {
  const trimmedTitle = (title || '').trim()
  const trimmedDescription = (description || '').trim()
  const combinedText = trimmedTitle
    ? `${trimmedTitle}. ${trimmedDescription}`
    : trimmedDescription

  let response
  try {
    response = await fetch(ANALYZE_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        description: combinedText,
      }),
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
        : `AI classification request failed (HTTP ${response.status}).`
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
