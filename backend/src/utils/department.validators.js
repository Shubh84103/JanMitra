import { validateUuid } from './complaint.validators.js';
import { AppError } from './errors.js';

export function validateCreateDepartmentInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError('Request body must be a JSON object', 400, 'INVALID_BODY');
  }

  const errors = [];
  const name = typeof body.name === 'string' ? body.name.trim() : '';

  if (!name) {
    errors.push({ field: 'name', message: 'Department name is required' });
  } else if (name.length < 2 || name.length > 100) {
    errors.push({
      field: 'name',
      message: 'Department name must be between 2 and 100 characters',
    });
  }

  let description = null;
  if (body.description !== undefined && body.description !== null && body.description !== '') {
    if (typeof body.description !== 'string') {
      errors.push({ field: 'description', message: 'Description must be a string' });
    } else {
      const trimmed = body.description.trim();
      if (trimmed.length > 500) {
        errors.push({
          field: 'description',
          message: 'Description must not exceed 500 characters',
        });
      } else if (trimmed.length > 0) {
        description = trimmed;
      }
    }
  }

  if (errors.length > 0) {
    throw new AppError('Validation failed', 400, 'VALIDATION_ERROR', errors);
  }

  return { name, description };
}

export function validateUpdateDepartmentInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError('Request body must be a JSON object', 400, 'INVALID_BODY');
  }

  const hasName = body.name !== undefined;
  const hasDescription = body.description !== undefined;

  if (!hasName && !hasDescription) {
    throw new AppError(
      'At least one of name or description must be provided',
      400,
      'VALIDATION_ERROR'
    );
  }

  const errors = [];
  const updates = {};

  if (hasName) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      errors.push({ field: 'name', message: 'Department name cannot be empty' });
    } else if (name.length < 2 || name.length > 100) {
      errors.push({
        field: 'name',
        message: 'Department name must be between 2 and 100 characters',
      });
    } else {
      updates.name = name;
    }
  }

  if (hasDescription) {
    if (body.description === null || body.description === '') {
      updates.description = null;
    } else if (typeof body.description !== 'string') {
      errors.push({ field: 'description', message: 'Description must be a string' });
    } else {
      const trimmed = body.description.trim();
      if (trimmed.length > 500) {
        errors.push({
          field: 'description',
          message: 'Description must not exceed 500 characters',
        });
      } else {
        updates.description = trimmed.length > 0 ? trimmed : null;
      }
    }
  }

  if (errors.length > 0) {
    throw new AppError('Validation failed', 400, 'VALIDATION_ERROR', errors);
  }

  return updates;
}

export function validateRouteDepartmentInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError('Request body must be a JSON object', 400, 'INVALID_BODY');
  }

  if (!body.department_id) {
    throw new AppError('department_id is required', 400, 'VALIDATION_ERROR', [
      { field: 'department_id', message: 'department_id is required' },
    ]);
  }

  const department_id = validateUuid(body.department_id, 'department_id');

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

  return { department_id, remarks };
}
