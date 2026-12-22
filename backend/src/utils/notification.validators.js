import { AppError } from './errors.js';

export function validateNotificationListQuery(query = {}) {
  const errors = [];

  let page = 1;
  if (query.page !== undefined && query.page !== '') {
    const parsedPage = Number(query.page);
    if (!Number.isInteger(parsedPage) || parsedPage < 1) {
      errors.push({ field: 'page', message: 'page must be a positive integer' });
    } else {
      page = parsedPage;
    }
  }

  let limit = 10;
  if (query.limit !== undefined && query.limit !== '') {
    const parsedLimit = Number(query.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      errors.push({
        field: 'limit',
        message: 'limit must be an integer between 1 and 100',
      });
    } else {
      limit = parsedLimit;
    }
  }

  let is_read = null;
  if (query.is_read !== undefined && query.is_read !== '') {
    if (query.is_read === true || query.is_read === 'true') {
      is_read = true;
    } else if (query.is_read === false || query.is_read === 'false') {
      is_read = false;
    } else {
      errors.push({
        field: 'is_read',
        message: 'is_read must be a boolean (true or false)',
      });
    }
  }

  if (errors.length > 0) {
    throw new AppError('Invalid query parameters', 400, 'VALIDATION_ERROR', errors);
  }

  return { page, limit, is_read };
}
