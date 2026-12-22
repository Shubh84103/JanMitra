import { defaultOfficialAuthService } from '../services/officialAuth.service.js';
import { AppError } from '../utils/errors.js';

export function createOfficialAuthMiddleware(authService = defaultOfficialAuthService) {
  async function authenticateOfficial(req, _res, next) {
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

      const official = await authService.verifyOfficialToken(token);
      req.accessToken = token;
      req.official = official;
      next();
    } catch (err) {
      next(err);
    }
  }

  function authorizeOfficial(...allowedRoles) {
    return (req, _res, next) => {
      if (!req.official) {
        return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      }

      if (!allowedRoles.includes(req.official.role)) {
        return next(
          new AppError(
            `Access denied. Required portal role: ${allowedRoles.join(' or ')}`,
            403,
            'FORBIDDEN'
          )
        );
      }

      return next();
    };
  }

  return { authenticateOfficial, authorizeOfficial };
}

export const { authenticateOfficial, authorizeOfficial } = createOfficialAuthMiddleware();
