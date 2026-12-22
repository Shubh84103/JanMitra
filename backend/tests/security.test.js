import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createRateLimiter } from '../src/middleware/rateLimit.middleware.js';
import { errorHandler } from '../src/utils/errors.js';

describe('Security middleware and error handling', () => {
  it('enforces rate limits and sets Retry-After header when exceeded', async () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 2 });
    const headers = {};
    const res = {
      setHeader(k, v) {
        headers[k] = v;
      },
    };
    const req = { ip: '127.0.0.1' };

    const callLimiter = () =>
      new Promise((resolve) => limiter(req, res, (err) => resolve(err || null)));

    assert.equal(await callLimiter(), null);
    assert.equal(await callLimiter(), null);

    const blocked = await callLimiter();
    assert.equal(blocked.statusCode, 429);
    assert.equal(blocked.code, 'RATE_LIMIT_EXCEEDED');
    assert.ok(Number(headers['Retry-After']) >= 1);
  });

  it('sanitizes unexpected errors without leaking stack traces or secrets', () => {
    let statusSent = null;
    let bodySent = null;
    const res = {
      status(code) {
        statusSent = code;
        return this;
      },
      json(payload) {
        bodySent = payload;
      },
    };

    errorHandler(new Error('Sensitive internal DB string'), {}, res, () => {});
    assert.equal(statusSent, 500);
    assert.deepEqual(bodySent, {
      status: 'error',
      code: 'INTERNAL_ERROR',
      message: 'An unexpected internal error occurred',
    });
  });
});
