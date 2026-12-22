import { defaultOfficialDashboardService } from '../services/officialDashboard.service.js';
import { defaultOfficialWorkersService } from '../services/officialWorkers.service.js';
import { validateUuid } from '../utils/complaint.validators.js';
import { AppError } from '../utils/errors.js';

const ALLOWED_STATUS_VALUES = [
  'submitted',
  'classified',
  'assigned',
  'in_progress',
  'resolved',
  'closed',
  'rejected',
];

export async function getOfficialComplaints(req, res, next) {
  try {
    const status =
      typeof req.query.status === 'string' && req.query.status.trim()
        ? req.query.status.trim().toLowerCase()
        : undefined;

    if (status && !ALLOWED_STATUS_VALUES.includes(status)) {
      throw new AppError(
        `Invalid status filter. Allowed values: ${ALLOWED_STATUS_VALUES.join(', ')}`,
        400,
        'VALIDATION_ERROR'
      );
    }

    const { statistics, complaints } =
      await defaultOfficialDashboardService.fetchDepartmentDashboardData(
        req.official,
        { status }
      );

    res.status(200).json({
      status: 'ok',
      data: {
        official: req.official,
        statistics,
        complaints,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function patchOfficialComplaintStatus(req, res, next) {
  try {
    const complaintId = validateUuid(req.params.id, 'complaint id');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const status = typeof body.status === 'string' ? body.status.trim().toLowerCase() : '';

    if (!status || !ALLOWED_STATUS_VALUES.includes(status)) {
      throw new AppError(
        `Valid status is required (${ALLOWED_STATUS_VALUES.join(', ')})`,
        400,
        'VALIDATION_ERROR'
      );
    }

    const result = await defaultOfficialDashboardService.updateComplaintProgress(
      complaintId,
      req.official,
      {
        status,
        remarks: body.remarks,
        resolution_description: body.resolution_description,
        action_taken: body.action_taken,
        after_photo_url: body.after_photo_url,
      }
    );

    res.status(200).json({
      status: 'ok',
      message: 'Complaint progress updated successfully',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function getHodDashboard(req, res, next) {
  try {
    const range =
      typeof req.query.range === 'string' && req.query.range.trim()
        ? req.query.range.trim()
        : '30d';
    const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';

    const summary = await defaultOfficialDashboardService.getHodDashboardSummary(
      req.official,
      { range, from, to }
    );

    res.status(200).json({
      status: 'ok',
      data: {
        hod: req.official,
        ...summary,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getHodOfficialById(req, res, next) {
  try {
    const officialId = validateUuid(req.params.id, 'official id');
    const detail = await defaultOfficialDashboardService.getHodOfficialDetail(
      req.official,
      officialId
    );

    res.status(200).json({
      status: 'ok',
      data: detail,
    });
  } catch (err) {
    next(err);
  }
}

export async function getHodCategories(req, res, next) {
  try {
    const range =
      typeof req.query.range === 'string' && req.query.range.trim()
        ? req.query.range.trim()
        : 'all';
    const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';

    const analytics = await defaultOfficialDashboardService.getHodCategoryAnalytics(
      req.official,
      { range, from, to }
    );

    res.status(200).json({
      status: 'ok',
      data: analytics,
    });
  } catch (err) {
    next(err);
  }
}

export async function getOfficialWorkers(req, res, next) {
  try {
    const result = await defaultOfficialWorkersService.listDepartmentWorkers(
      req.official,
      {
        search: typeof req.query.search === 'string' ? req.query.search : '',
        designation:
          typeof req.query.designation === 'string' ? req.query.designation : '',
        availability:
          typeof req.query.availability === 'string' ? req.query.availability : '',
        area: typeof req.query.area === 'string' ? req.query.area : '',
      }
    );

    res.status(200).json({
      status: 'ok',
      data: {
        official: req.official,
        ...result,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function patchOfficialWorkerAvailability(req, res, next) {
  try {
    const workerId = validateUuid(req.params.id, 'worker id');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await defaultOfficialWorkersService.updateWorkerAvailability(
      workerId,
      req.official,
      {
        availability_status: body.availability_status,
        current_task: body.current_task,
      }
    );

    res.status(200).json({
      status: 'ok',
      message: 'Worker availability updated successfully',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}
