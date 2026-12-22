import { supabase } from '../config/supabase.js';
import { AppError } from '../utils/errors.js';

/**
 * Verifies the Bearer access token with Supabase Auth and attaches `req.user` and `req.accessToken`.
 */
export async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError(
        'Missing or malformed Authorization header. Expected: Bearer <token>',
        401,
        'UNAUTHORIZED'
      );
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new AppError('Access token is required', 401, 'UNAUTHORIZED');
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(token);

    if (authError || !user) {
      throw new AppError('Invalid or expired access token', 401, 'INVALID_TOKEN');
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name, phone, role, created_at')
      .eq('id', user.id)
      .single();

    if (profileError || !profile) {
      throw new AppError(
        'Authenticated user profile not found',
        404,
        'PROFILE_NOT_FOUND'
      );
    }

    req.accessToken = token;
    req.user = {
      id: profile.id,
      email: user.email,
      full_name: profile.full_name,
      phone: profile.phone,
      role: profile.role,
      created_at: profile.created_at,
    };

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Role-based authorization middleware factory.
 * Allowed roles in JanMitra: 'citizen', 'officer', 'admin'.
 */
export function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          `Access denied. Required role: ${allowedRoles.join(' or ')}`,
          403,
          'FORBIDDEN'
        )
      );
    }

    return next();
  };
}
