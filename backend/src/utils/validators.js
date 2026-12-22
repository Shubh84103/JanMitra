import { AppError } from './errors.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[+]?[0-9\s\-()]{7,20}$/;

function normalizeString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function validateEmail(email, errors) {
  const normalized = normalizeString(email).toLowerCase();
  if (!normalized) {
    errors.push({ field: 'email', message: 'Email is required' });
  } else if (!EMAIL_REGEX.test(normalized)) {
    errors.push({ field: 'email', message: 'Email must be a valid email address' });
  }
  return normalized;
}

function validatePassword(password, errors, { requireStrength = true } = {}) {
  if (typeof password !== 'string' || password.length === 0) {
    errors.push({ field: 'password', message: 'Password is required' });
    return '';
  }
  if (requireStrength && password.length < 8) {
    errors.push({
      field: 'password',
      message: 'Password must be at least 8 characters long',
    });
  }
  if (password.length > 128) {
    errors.push({
      field: 'password',
      message: 'Password must not exceed 128 characters',
    });
  }
  return password;
}

function validateFullName(fullName, errors) {
  const normalized = normalizeString(fullName);
  if (!normalized) {
    errors.push({ field: 'full_name', message: 'Full name is required' });
  } else if (normalized.length < 2 || normalized.length > 100) {
    errors.push({
      field: 'full_name',
      message: 'Full name must be between 2 and 100 characters',
    });
  }
  return normalized;
}

function validatePhone(phone, errors) {
  if (phone === undefined || phone === null || phone === '') {
    return null;
  }
  const normalized = normalizeString(phone);
  if (!PHONE_REGEX.test(normalized)) {
    errors.push({
      field: 'phone',
      message: 'Phone number format is invalid',
    });
  }
  return normalized;
}

export function validateRegisterInput(body) {
  if (!body || typeof body !== 'object') {
    throw new AppError('Request body must be a JSON object', 400, 'INVALID_BODY');
  }

  // Explicitly block any attempt by public users to request officer or admin roles
  if (body.role !== undefined && body.role !== 'citizen') {
    throw new AppError(
      'Public registration only creates citizen accounts. Role selection is not permitted.',
      403,
      'ROLE_FORBIDDEN'
    );
  }

  const errors = [];
  const email = validateEmail(body.email, errors);
  const password = validatePassword(body.password, errors, { requireStrength: true });
  const full_name = validateFullName(body.full_name, errors);
  const phone = validatePhone(body.phone, errors);

  if (errors.length > 0) {
    throw new AppError('Validation failed', 400, 'VALIDATION_ERROR', errors);
  }

  return { email, password, full_name, phone };
}

export function validateLoginInput(body) {
  if (!body || typeof body !== 'object') {
    throw new AppError('Request body must be a JSON object', 400, 'INVALID_BODY');
  }

  const errors = [];
  const email = validateEmail(body.email, errors);
  const password = validatePassword(body.password, errors, { requireStrength: false });

  if (errors.length > 0) {
    throw new AppError('Validation failed', 400, 'VALIDATION_ERROR', errors);
  }

  return { email, password };
}

export function validateCreateOfficerInput(body) {
  if (!body || typeof body !== 'object') {
    throw new AppError('Request body must be a JSON object', 400, 'INVALID_BODY');
  }

  if (body.role !== undefined && body.role !== 'officer') {
    throw new AppError(
      'This endpoint only creates officer accounts',
      400,
      'INVALID_ROLE'
    );
  }

  const errors = [];
  const email = validateEmail(body.email, errors);
  const password = validatePassword(body.password, errors, { requireStrength: true });
  const full_name = validateFullName(body.full_name, errors);
  const phone = validatePhone(body.phone, errors);

  if (errors.length > 0) {
    throw new AppError('Validation failed', 400, 'VALIDATION_ERROR', errors);
  }

  return { email, password, full_name, phone };
}

const UID_REGEX = /^[A-Za-z0-9]{8,}$/;

export function validateOfficialUidLoginInput(body) {
  if (!body || typeof body !== 'object') {
    throw new AppError('Request body must be a JSON object', 400, 'INVALID_BODY');
  }

  const errors = [];
  const rawUid = typeof body.uid === 'string' ? body.uid : '';
  const uid = rawUid.toUpperCase();

  if (!rawUid.trim()) {
    errors.push({ field: 'uid', message: 'Government Unique ID (UID) is required' });
  } else if (!UID_REGEX.test(rawUid)) {
    errors.push({
      field: 'uid',
      message:
        'UID must contain at least 8 letters or numbers. Special characters and spaces are not allowed.',
    });
  }

  const password = validatePassword(body.password, errors, { requireStrength: false });

  if (errors.length > 0) {
    throw new AppError('Validation failed', 400, 'VALIDATION_ERROR', errors);
  }

  return { uid, password };
}
