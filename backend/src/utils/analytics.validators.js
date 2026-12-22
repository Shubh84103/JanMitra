import { AppError } from './errors.js';

export const ALLOWED_TREND_PERIODS = ['daily', 'weekly', 'monthly'];

const MAX_RANGE_DAYS = {
  daily: 366,
  weekly: 730,
  monthly: 1096,
};

function parseDateParam(value, fieldName, { endOfDay = false } = {}) {
  const dateOnlyMatch = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
  const parsed = new Date(
    dateOnlyMatch
      ? `${value.trim()}${endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z'}`
      : value
  );

  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(`Invalid '${fieldName}' date parameter`, 400, 'VALIDATION_ERROR', [
      { field: fieldName, message: `${fieldName} must be a valid ISO date` },
    ]);
  }
  return parsed;
}

export function validateTrendsQuery(query = {}) {
  const period =
    query.period !== undefined && query.period !== ''
      ? String(query.period).trim().toLowerCase()
      : 'daily';

  if (!ALLOWED_TREND_PERIODS.includes(period)) {
    throw new AppError('Invalid period parameter', 400, 'VALIDATION_ERROR', [
      {
        field: 'period',
        message: `period must be one of: ${ALLOWED_TREND_PERIODS.join(', ')}`,
      },
    ]);
  }

  const now = new Date();
  const toDate =
    query.to !== undefined && query.to !== ''
      ? parseDateParam(query.to, 'to', { endOfDay: true })
      : now;

  let fromDate;
  if (query.from !== undefined && query.from !== '') {
    fromDate = parseDateParam(query.from, 'from', { endOfDay: false });
  } else {
    const defaultDays = period === 'daily' ? 30 : period === 'weekly' ? 84 : 365;
    fromDate = new Date(toDate.getTime() - defaultDays * 24 * 60 * 60 * 1000);
  }

  if (fromDate.getTime() > toDate.getTime()) {
    throw new AppError("'from' date must not be after 'to' date", 400, 'VALIDATION_ERROR');
  }

  const diffDays = (toDate.getTime() - fromDate.getTime()) / (24 * 60 * 60 * 1000);
  const maxDays = MAX_RANGE_DAYS[period];
  if (diffDays > maxDays) {
    throw new AppError(
      `Date range for '${period}' trends cannot exceed ${maxDays} days`,
      400,
      'DATE_RANGE_TOO_LARGE'
    );
  }

  return {
    period,
    from: fromDate.toISOString(),
    to: toDate.toISOString(),
  };
}
