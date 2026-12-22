const ALLOWED_PRIORITIES = ['low', 'medium', 'high', 'critical'];

function getAiConfig() {
  const baseUrl = (process.env.AI_SERVICE_URL || 'http://localhost:8000').trim().replace(/\/+$/, '');
  const classifyPath = (process.env.AI_SERVICE_CLASSIFY_PATH || '/api/ai/analyze').trim();
  const parsedTimeout = Number(process.env.AI_SERVICE_TIMEOUT_MS || 5000);
  const timeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 5000;
  const apiKey = process.env.AI_SERVICE_API_KEY?.trim() || null;

  return {
    endpoint: `${baseUrl}${classifyPath.startsWith('/') ? '' : '/'}${classifyPath}`,
    timeoutMs,
    apiKey,
  };
}

/**
 * Validates and normalizes the classification response from the Python AI service.
 */
export function validateAiClassificationResponse(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, reason: 'AI response must be a JSON object' };
  }

  const category =
    typeof payload.category === 'string' && payload.category.trim()
      ? payload.category.trim()
      : null;

  if (!category) {
    return { valid: false, reason: 'AI response missing valid category' };
  }

  const rawPriority =
    typeof payload.priority === 'string' ? payload.priority.trim().toLowerCase() : '';
  if (!ALLOWED_PRIORITIES.includes(rawPriority)) {
    return {
      valid: false,
      reason: `AI response priority must be one of: ${ALLOWED_PRIORITIES.join(', ')}`,
    };
  }

  const confidenceNum = Number(payload.confidence);
  if (!Number.isFinite(confidenceNum) || confidenceNum < 0 || confidenceNum > 1) {
    return {
      valid: false,
      reason: 'AI response confidence must be a number between 0 and 1',
    };
  }

  const recommended_department =
    typeof payload.recommended_department === 'string' && payload.recommended_department.trim()
      ? payload.recommended_department.trim()
      : null;

  let explanation = null;
  if (typeof payload.explanation === 'string' && payload.explanation.trim()) {
    explanation = payload.explanation.trim().slice(0, 2000);
  } else if (payload.explanation && typeof payload.explanation === 'object' && !Array.isArray(payload.explanation)) {
    const summary =
      typeof payload.explanation.overall_summary === 'string' &&
      payload.explanation.overall_summary.trim()
        ? payload.explanation.overall_summary.trim()
        : [
            payload.explanation.category_explanation,
            payload.explanation.priority_explanation,
            payload.explanation.department_explanation,
          ]
            .filter((v) => typeof v === 'string' && v.trim())
            .join(' ')
            .trim();
    if (summary) {
      explanation = summary.slice(0, 2000);
    }
  }

  return {
    valid: true,
    data: {
      category,
      priority: rawPriority,
      recommended_department,
      ai_confidence: Number(confidenceNum.toFixed(4)),
      ai_explanation: explanation,
    },
  };
}

/**
 * Factory for the AI classification client. Accepts custom fetchImpl for isolated unit tests.
 */
export function createAiService({ fetchImpl = fetch, configOverride = null } = {}) {
  async function classifyComplaint({ complaint_id, title, description, language = 'en' }) {
    const config = configOverride || getAiConfig();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);

    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (config.apiKey) {
      headers['X-Internal-API-Key'] = config.apiKey;
    }

    try {
      const response = await fetchImpl(config.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          complaint_id,
          title,
          description,
          language: language || 'en',
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        return {
          ok: false,
          reason: 'AI_HTTP_ERROR',
          message: `AI service responded with HTTP ${response.status}`,
        };
      }

      let rawJson;
      try {
        rawJson = await response.json();
      } catch {
        return {
          ok: false,
          reason: 'INVALID_AI_JSON',
          message: 'AI service returned non-JSON response',
        };
      }

      const validation = validateAiClassificationResponse(rawJson);
      if (!validation.valid) {
        return {
          ok: false,
          reason: 'INVALID_AI_RESPONSE',
          message: validation.reason,
        };
      }

      return {
        ok: true,
        data: validation.data,
      };
    } catch (err) {
      if (err?.name === 'AbortError') {
        return {
          ok: false,
          reason: 'AI_TIMEOUT',
          message: `AI service request timed out after ${config.timeoutMs}ms`,
        };
      }

      return {
        ok: false,
        reason: 'AI_UNAVAILABLE',
        message: err?.message || 'AI service connection failed',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return { classifyComplaint };
}

const defaultAiService = createAiService();

export const classifyComplaint = defaultAiService.classifyComplaint;
