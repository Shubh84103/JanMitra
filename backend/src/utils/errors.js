/**
 * Custom application error with HTTP status code and optional machine-readable code.
 */
export class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/**
 * 404 handler for unmatched routes.
 */
export function notFoundHandler(req, res) {
  res.status(404).json({
    status: 'error',
    code: 'NOT_FOUND',
    message: `Route ${req.method} ${req.originalUrl} not found`,
  });
}

/**
 * Centralized Express error handler. Never leaks stack traces or secrets in responses.
 */
export function errorHandler(err, _req, res, _next) {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      status: 'error',
      code: 'INVALID_JSON',
      message: 'Malformed JSON in request body',
    });
  }

  const statusCode = err instanceof AppError ? err.statusCode : 500;
  const code = err instanceof AppError ? err.code : 'INTERNAL_ERROR';
  const message =
    err instanceof AppError ? err.message : 'An unexpected internal error occurred';

  if (statusCode >= 500) {
    console.error(`[${code}]`, err.message);
  }

  const payload = {
    status: 'error',
    code,
    message,
  };

  if (err instanceof AppError && err.details) {
    payload.details = err.details;
  }

  res.status(statusCode).json(payload);
}
