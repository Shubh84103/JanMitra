import { AppError } from '../utils/errors.js';

/**
 * Lightweight in-memory fixed-window rate limiter middleware.
 * Suitable for single-instance Express deployments; replace with Redis store for multi-instance scaling.
 */
export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 60,
  message = 'Too many requests, please try again later.',
  keyGenerator = (req) => req.ip || req.socket?.remoteAddress || 'unknown',
} = {}) {
  const buckets = new Map();

  return (req, res, next) => {
    const now = Date.now();
    const key = keyGenerator(req);
    const entry = buckets.get(key);

    if (!entry || now >= entry.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (entry.count >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return next(new AppError(message, 429, 'RATE_LIMIT_EXCEEDED'));
    }

    entry.count += 1;
    return next();
  };
}
