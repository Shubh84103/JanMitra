import { validateUuid } from './complaint.validators.js';
import { AppError } from './errors.js';

export function validateAssignInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError('Request body must be a JSON object', 400, 'INVALID_BODY');
  }

  if (body.assigned_by !== undefined || body.complaint_id !== undefined) {
    throw new AppError(
      'assigned_by and complaint_id cannot be provided by the client',
      400,
      'FORBIDDEN_FIELDS'
    );
  }

  if (!body.officer_id) {
    throw new AppError('officer_id is required', 400, 'VALIDATION_ERROR', [
      { field: 'officer_id', message: 'officer_id is required' },
    ]);
  }

  const officer_id = validateUuid(body.officer_id, 'officer_id');

  let remarks = null;
  if (body.remarks !== undefined && body.remarks !== null && body.remarks !== '') {
    if (typeof body.remarks !== 'string') {
      throw new AppError('Validation failed', 400, 'VALIDATION_ERROR', [
        { field: 'remarks', message: 'remarks must be a string' },
      ]);
    }
    const trimmed = body.remarks.trim();
    if (trimmed.length > 1000) {
      throw new AppError('Validation failed', 400, 'VALIDATION_ERROR', [
        { field: 'remarks', message: 'remarks must not exceed 1000 characters' },
      ]);
    }
    if (trimmed.length > 0) remarks = trimmed;
  }

  return { officer_id, remarks };
}

export function validateAssignmentListQuery(query = {}) {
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

  if (errors.length > 0) {
    throw new AppError('Invalid query parameters', 400, 'VALIDATION_ERROR', errors);
  }

  let officer_id = null;
  if (query.officer_id !== undefined && query.officer_id !== '') {
    officer_id = validateUuid(query.officer_id, 'officer_id');
  }

  let complaint_id = null;
  if (query.complaint_id !== undefined && query.complaint_id !== '') {
    complaint_id = validateUuid(query.complaint_id, 'complaint_id');
  }

  return { page, limit, officer_id, complaint_id };
}
