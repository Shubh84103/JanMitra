import crypto from 'node:crypto';

const VALID_LANGUAGES = new Set(['en', 'te', 'hi']);
const fallbackSessionSecret = crypto.randomBytes(32).toString('hex');

export function getDatabaseConfig() {
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const tableName = (process.env.CITIZENS_TABLE || 'citizens').trim() || 'citizens';

  return {
    configured: Boolean(supabaseUrl && serviceRoleKey),
    supabaseUrl,
    serviceRoleKey,
    tableName,
    sessionSecret: (process.env.SESSION_SECRET || '').trim() || fallbackSessionSecret,
  };
}

export function getPublicDatabaseStatus() {
  const config = getDatabaseConfig();
  return {
    configured: config.configured,
    provider: config.configured ? 'supabase_postgres' : null,
  };
}

function buildSupabaseHeaders(serviceRoleKey, extra = {}) {
  return {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

export async function findCitizenByPhone(normalizedPhone, { fetchImpl = fetch } = {}) {
  const config = getDatabaseConfig();
  if (!config.configured) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'DATABASE_NOT_CONFIGURED',
      message:
        'Database is not configured on the backend. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in backend/.env.',
    };
  }

  const endpoint =
    `${config.supabaseUrl}/rest/v1/${encodeURIComponent(config.tableName)}` +
    `?phone=eq.${encodeURIComponent(normalizedPhone)}` +
    '&select=id,full_name,phone,email,preferred_language,created_at&limit=1';

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'GET',
      headers: buildSupabaseHeaders(config.serviceRoleKey),
    });
  } catch {
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: 'Unable to reach the citizen database.',
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: `Database lookup failed (status ${response.status}).`,
    };
  }

  const rows = await response.json();
  const row = Array.isArray(rows) ? rows[0] || null : null;
  return {
    ok: true,
    citizen: row
      ? {
          id: row.id,
          fullName: row.full_name,
          phone: row.phone,
          email: row.email || null,
          preferredLanguage: row.preferred_language || 'en',
          createdAt: row.created_at,
        }
      : null,
  };
}

export async function createCitizenAccount(
  { fullName, phone, email = null, preferredLanguage = 'en' },
  { fetchImpl = fetch } = {}
) {
  const config = getDatabaseConfig();
  if (!config.configured) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'DATABASE_NOT_CONFIGURED',
      message:
        'OTP was verified, but the database is not configured on the backend. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in backend/.env to store citizen accounts.',
    };
  }

  const safeLanguage = VALID_LANGUAGES.has(preferredLanguage) ? preferredLanguage : 'en';
  const endpoint = `${config.supabaseUrl}/rest/v1/${encodeURIComponent(config.tableName)}`;
  const payload = {
    full_name: fullName.trim(),
    phone,
    email: email ? email.trim() : null,
    preferred_language: safeLanguage,
    phone_verified: true,
  };

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: buildSupabaseHeaders(config.serviceRoleKey, {
        Prefer: 'return=representation',
      }),
      body: JSON.stringify(payload),
    });
  } catch {
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: 'Unable to reach the citizen database while creating the account.',
    };
  }

  if (response.status === 409) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'DUPLICATE_PHONE',
      message: 'A citizen account with this mobile number already exists. Please sign in instead.',
    };
  }

  if (!response.ok) {
    let errorData = {};
    try {
      errorData = await response.json();
    } catch {
      errorData = {};
    }
    if (errorData?.code === '23505') {
      return {
        ok: false,
        httpStatus: 409,
        code: 'DUPLICATE_PHONE',
        message: 'A citizen account with this mobile number already exists. Please sign in instead.',
      };
    }
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: errorData?.message || `Failed to create citizen account (status ${response.status}).`,
    };
  }

  const createdRows = await response.json();
  const created = Array.isArray(createdRows) ? createdRows[0] : createdRows;
  if (!created || !created.id) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: 'Database did not return the created citizen record.',
    };
  }

  return {
    ok: true,
    httpStatus: 201,
    citizen: {
      id: created.id,
      fullName: created.full_name,
      phone: created.phone,
      email: created.email || null,
      preferredLanguage: created.preferred_language || safeLanguage,
      createdAt: created.created_at,
    },
  };
}

// Issues a signed, stateless HMAC session token (no password stored).
export function createSessionToken(citizen) {
  const config = getDatabaseConfig();
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JM' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: citizen.id,
      phone: citizen.phone,
      role: 'citizen',
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24, // 24 hours
    })
  ).toString('base64url');
  const signature = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}
