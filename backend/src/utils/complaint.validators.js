import { AppError } from './errors.js';

export const COMPLAINT_STATUSES = [
  'submitted',
  'classified',
  'assigned',
  'in_progress',
  'resolved',
  'closed',
  'rejected',
];

export const ALLOWED_STATUS_TRANSITIONS = {
  submitted: ['classified', 'assigned', 'in_progress', 'rejected'],
  classified: ['assigned', 'in_progress', 'rejected'],
  assigned: ['in_progress', 'resolved', 'rejected'],
  in_progress: ['resolved', 'rejected'],
  resolved: ['closed', 'in_progress'],
  closed: [],
  rejected: [],
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LANGUAGE_REGEX = /^[a-zA-Z]{2,5}(-[a-zA-Z]{2,5})?$/;

export function validateUuid(id, label = 'id') {
  if (typeof id !== 'string' || !UUID_REGEX.test(id.trim())) {
    throw new AppError(`Invalid ${label}: must be a valid UUID`, 400, 'INVALID_ID');
  }
  return id.trim();
}

export function isValidStatusTransition(currentStatus, nextStatus) {
  const allowed = ALLOWED_STATUS_TRANSITIONS[currentStatus];
  if (!Array.isArray(allowed)) return false;
  return allowed.includes(nextStatus);
}

export function validateCreateComplaintInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError('Request body must be a JSON object', 400, 'INVALID_BODY');
  }

  if (body.citizen_id !== undefined || body.status !== undefined) {
    throw new AppError(
      'citizen_id and status cannot be provided by the client',
      400,
      'FORBIDDEN_FIELDS'
    );
  }

  const errors = [];

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title) {
    errors.push({ field: 'title', message: 'Title is required' });
  } else if (title.length < 5 || title.length > 200) {
    errors.push({
      field: 'title',
      message: 'Title must be between 5 and 200 characters',
    });
  }

  const description =
    typeof body.description === 'string' ? body.description.trim() : '';
  if (!description) {
    errors.push({ field: 'description', message: 'Description is required' });
  } else if (description.length < 10 || description.length > 5000) {
    errors.push({
      field: 'description',
      message: 'Description must be between 10 and 5000 characters',
    });
  }

  let latitude = null;
  let longitude = null;
  const hasLat = body.latitude !== undefined && body.latitude !== null && body.latitude !== '';
  const hasLng = body.longitude !== undefined && body.longitude !== null && body.longitude !== '';

  if (hasLat !== hasLng) {
    errors.push({
      field: 'location',
      message: 'Both latitude and longitude must be provided together',
    });
  } else if (hasLat && hasLng) {
    const parsedLat = Number(body.latitude);
    const parsedLng = Number(body.longitude);

    if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
      errors.push({
        field: 'latitude',
        message: 'Latitude must be a number between -90 and 90',
      });
    } else {
      latitude = parsedLat;
    }

    if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      errors.push({
        field: 'longitude',
        message: 'Longitude must be a number between -180 and 180',
      });
    } else {
      longitude = parsedLng;
    }
  }

  let language = 'en';
  if (body.language !== undefined && body.language !== null && body.language !== '') {
    const normalizedLang =
      typeof body.language === 'string' ? body.language.trim().toLowerCase() : '';
    if (!LANGUAGE_REGEX.test(normalizedLang)) {
      errors.push({
        field: 'language',
        message: 'Language must be a valid language code (e.g., en, hi, en-IN)',
      });
    } else {
      language = normalizedLang;
    }
  }

  let category = null;
  if (body.category !== undefined && body.category !== null && body.category !== '') {
    if (typeof body.category !== 'string') {
      errors.push({ field: 'category', message: 'Category must be a string' });
    } else {
      const trimmedCat = body.category.trim();
      if (trimmedCat.length > 100) {
        errors.push({
          field: 'category',
          message: 'Category must not exceed 100 characters',
        });
      } else if (trimmedCat.length > 0) {
        category = trimmedCat;
      }
    }
  }

  if (errors.length > 0) {
    throw new AppError('Validation failed', 400, 'VALIDATION_ERROR', errors);
  }

  return {
    title,
    description,
    category,
    latitude,
    longitude,
    language,
  };
}

export function validateComplaintListQuery(query = {}) {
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

  let status = null;
  if (query.status !== undefined && query.status !== '') {
    const normalizedStatus =
      typeof query.status === 'string' ? query.status.trim().toLowerCase() : '';
    if (!COMPLAINT_STATUSES.includes(normalizedStatus)) {
      errors.push({
        field: 'status',
        message: `status must be one of: ${COMPLAINT_STATUSES.join(', ')}`,
      });
    } else {
      status = normalizedStatus;
    }
  }

  if (errors.length > 0) {
    throw new AppError('Invalid query parameters', 400, 'VALIDATION_ERROR', errors);
  }

  return { page, limit, status };
}

export function validateUpdateStatusInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError('Request body must be a JSON object', 400, 'INVALID_BODY');
  }

  const errors = [];
  const status = typeof body.status === 'string' ? body.status.trim().toLowerCase() : '';

  if (!status) {
    errors.push({ field: 'status', message: 'status is required' });
  } else if (!COMPLAINT_STATUSES.includes(status)) {
    errors.push({
      field: 'status',
      message: `status must be one of: ${COMPLAINT_STATUSES.join(', ')}`,
    });
  }

  let remarks = null;
  if (body.remarks !== undefined && body.remarks !== null && body.remarks !== '') {
    if (typeof body.remarks !== 'string') {
      errors.push({ field: 'remarks', message: 'remarks must be a string' });
    } else {
      const trimmed = body.remarks.trim();
      if (trimmed.length > 1000) {
        errors.push({
          field: 'remarks',
          message: 'remarks must not exceed 1000 characters',
        });
      } else if (trimmed.length > 0) {
        remarks = trimmed;
      }
    }
  }

  let resolution_description = null;
  if (
    body.resolution_description !== undefined &&
    body.resolution_description !== null &&
    body.resolution_description !== ''
  ) {
    if (typeof body.resolution_description !== 'string') {
      errors.push({
        field: 'resolution_description',
        message: 'resolution_description must be a string',
      });
    } else {
      const trimmedRes = body.resolution_description.trim();
      if (trimmedRes.length > 2000) {
        errors.push({
          field: 'resolution_description',
          message: 'resolution_description must not exceed 2000 characters',
        });
      } else if (trimmedRes.length > 0) {
        resolution_description = trimmedRes;
      }
    }
  }

  if (status === 'resolved' && !resolution_description && !remarks) {
    errors.push({
      field: 'resolution_description',
      message: 'A resolution description (or remarks) is required when marking a complaint as resolved',
    });
  }

  const action_taken =
    typeof body.action_taken === 'string' && body.action_taken.trim()
      ? body.action_taken.trim().slice(0, 500)
      : null;

  const after_photo_url =
    typeof body.after_photo_url === 'string' && body.after_photo_url.trim()
      ? body.after_photo_url.trim().slice(0, 2000)
      : null;

  const department_name =
    typeof body.department_name === 'string' && body.department_name.trim()
      ? body.department_name.trim().slice(0, 150)
      : null;

  if (errors.length > 0) {
    throw new AppError('Validation failed', 400, 'VALIDATION_ERROR', errors);
  }

  if (status === 'resolved') {
    return {
      status,
      remarks,
      resolution_description: resolution_description || remarks,
      action_taken,
      after_photo_url,
      department_name,
    };
  }

  return { status, remarks };
}
