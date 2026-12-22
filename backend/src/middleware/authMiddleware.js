import crypto from 'node:crypto';
import { getDatabaseConfig } from '../utils/citizenStore.js';

function timingSafeBase64UrlEqual(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies an HS256 session token issued by citizenStore.createSessionToken().
 * Returns decoded payload on success or null on invalid/expired token.
 */
export function verifySessionToken(token, { secretOverride = null } = {}) {
  if (typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  const secret = secretOverride || getDatabaseConfig().sessionSecret;
  if (!secret) return null;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64url');

  if (!timingSafeBase64UrlEqual(sigB64, expectedSig)) {
    return null;
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (!payload || typeof payload !== 'object' || !payload.sub || !payload.role) {
    return null;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === 'number' && nowSeconds > payload.exp) {
    return null;
  }

  return payload;
}

function extractBearerToken(req) {
  const authHeader = req.headers?.authorization || '';
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  return authHeader.slice('Bearer '.length).trim() || null;
}

export function optionalAuth(req, _res, next) {
  const token = extractBearerToken(req);
  if (token) {
    const payload = verifySessionToken(token);
    if (payload) {
      req.user = {
        id: payload.sub,
        phone: payload.phone || null,
        role: payload.role,
      };
    }
  }
  next();
}

export function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({
      code: 'AUTH_REQUIRED',
      message: 'Authentication token is required to access this endpoint.',
    });
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    return res.status(401).json({
      code: 'INVALID_OR_EXPIRED_TOKEN',
      message: 'Session token is invalid or has expired. Please sign in again.',
    });
  }

  req.user = {
    id: payload.sub,
    phone: payload.phone || null,
    role: payload.role,
  };
  return next();
}

export function requireRole(...allowedRoles) {
  const allowed = new Set(allowedRoles);
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        code: 'AUTH_REQUIRED',
        message: 'Authentication is required.',
      });
    }
    if (!allowed.has(req.user.role)) {
      return res.status(403).json({
        code: 'FORBIDDEN_ROLE',
        message: `Access denied. Required role: ${[...allowed].join(' or ')}.`,
      });
    }
    return next();
  };
}
