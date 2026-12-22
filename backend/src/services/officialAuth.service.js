import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { supabase } from '../config/supabase.js';
import { AppError } from '../utils/errors.js';

const PORTAL_TOKEN_TTL_SECONDS = 8 * 60 * 60; // 8 hours
const revokedTokens = new Set();

function getJwtSecret() {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured) {
    return configured;
  }
  const fallbackSeed = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || 'janmitra-dev-secret';
  return crypto
    .createHmac('sha256', fallbackSeed)
    .update('janmitra-official-portal-jwt-key')
    .digest('hex');
}

function sanitizeOfficialAccount(account) {
  return {
    id: account.id,
    uid: account.uid,
    name: account.name,
    role: account.role,
    department: account.department,
    designation: account.designation,
    assigned_area: account.assigned_area ?? null,
    is_active: Boolean(account.is_active),
    created_at: account.created_at,
  };
}

export function createOfficialAuthService(db = supabase) {
  async function authenticatePortalAccount({ uid, password, expectedRole }) {
    const normalizedUid = String(uid || '').trim().toUpperCase();

    const { data: account, error } = await db
      .from('official_accounts')
      .select(
        'id, uid, name, password_hash, role, department, designation, assigned_area, is_active, created_at'
      )
      .eq('uid', normalizedUid)
      .maybeSingle();

    if (error) {
      console.error('Official account lookup failed:', {
        message: error.message,
        code: error.code,
      });
      if (error.code === 'PGRST205' || error.code === '42P01') {
        throw new AppError(
          'Official accounts table is not initialized. Execute migration 007_official_accounts.sql in Supabase SQL Editor and run npm run seed:officials.',
          503,
          'OFFICIAL_ACCOUNTS_NOT_INITIALIZED'
        );
      }
      throw new AppError('Failed to verify official credentials', 500, 'DATABASE_ERROR');
    }

    if (!account) {
      throw new AppError('Invalid UID or password', 401, 'INVALID_CREDENTIALS');
    }

    const passwordMatches = await bcrypt.compare(password, account.password_hash);
    if (!passwordMatches) {
      throw new AppError('Invalid UID or password', 401, 'INVALID_CREDENTIALS');
    }

    if (!account.is_active) {
      throw new AppError(
        'This account is currently inactive. Please contact your department administrator.',
        403,
        'ACCOUNT_INACTIVE'
      );
    }

    if (account.role !== expectedRole) {
      const message =
        expectedRole === 'HOD'
          ? 'Official accounts cannot sign in through the HOD portal. Please use Official Login.'
          : 'HOD accounts cannot sign in through the Official portal. Please use HOD Login.';
      throw new AppError(message, 403, 'PORTAL_ROLE_MISMATCH');
    }

    const token = jwt.sign(
      {
        sub: account.id,
        uid: account.uid,
        role: account.role,
        department: account.department,
        type: 'official_portal',
      },
      getJwtSecret(),
      { expiresIn: PORTAL_TOKEN_TTL_SECONDS }
    );

    return {
      user: sanitizeOfficialAccount(account),
      session: {
        access_token: token,
        token_type: 'Bearer',
        expires_in: PORTAL_TOKEN_TTL_SECONDS,
      },
    };
  }

  async function verifyOfficialToken(token) {
    if (!token || revokedTokens.has(token)) {
      throw new AppError('Invalid or expired access token', 401, 'INVALID_TOKEN');
    }

    let payload;
    try {
      payload = jwt.verify(token, getJwtSecret());
    } catch {
      throw new AppError('Invalid or expired access token', 401, 'INVALID_TOKEN');
    }

    if (!payload || payload.type !== 'official_portal' || !payload.sub) {
      throw new AppError('Invalid or expired access token', 401, 'INVALID_TOKEN');
    }

    const { data: account, error } = await db
      .from('official_accounts')
      .select(
        'id, uid, name, role, department, designation, assigned_area, is_active, created_at'
      )
      .eq('id', payload.sub)
      .maybeSingle();

    if (error) {
      throw new AppError('Failed to verify official session', 500, 'DATABASE_ERROR');
    }

    if (!account) {
      throw new AppError('Official account not found', 401, 'INVALID_TOKEN');
    }

    if (!account.is_active) {
      throw new AppError('This official account is inactive', 403, 'ACCOUNT_INACTIVE');
    }

    return sanitizeOfficialAccount(account);
  }

  function revokeOfficialToken(token) {
    if (token) {
      revokedTokens.add(token);
    }
  }

  return {
    loginOfficial: ({ uid, password }) =>
      authenticatePortalAccount({ uid, password, expectedRole: 'OFFICIAL' }),
    loginHod: ({ uid, password }) =>
      authenticatePortalAccount({ uid, password, expectedRole: 'HOD' }),
    verifyOfficialToken,
    revokeOfficialToken,
  };
}

export const defaultOfficialAuthService = createOfficialAuthService();
