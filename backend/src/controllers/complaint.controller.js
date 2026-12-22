import {
  getComplaintById,
  getComplaintHistory,
  listComplaints,
  reanalyzeComplaint,
  submitComplaint,
  trackComplaintByCode,
  updateComplaintStatus,
} from '../services/complaint.service.js';
import {
  validateComplaintListQuery,
  validateCreateComplaintInput,
  validateUpdateStatusInput,
  validateUuid,
} from '../utils/complaint.validators.js';

export async function createComplaint(req, res, next) {
  try {
    const input = validateCreateComplaintInput(req.body);
    const complaint = await submitComplaint(req.user.id, input);

    res.status(201).json({
      status: 'ok',
      message: 'Complaint submitted successfully',
      data: { complaint },
    });
  } catch (err) {
    next(err);
  }
}

export async function getComplaints(req, res, next) {
  try {
    const query = validateComplaintListQuery(req.query);
    const result = await listComplaints(req.user, query);

    res.status(200).json({
      status: 'ok',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function getComplaint(req, res, next) {
  try {
    const complaintId = validateUuid(req.params.id, 'complaint id');
    const complaint = await getComplaintById(complaintId, req.user);

    res.status(200).json({
      status: 'ok',
      data: { complaint },
    });
  } catch (err) {
    next(err);
  }
}

export async function patchComplaintStatus(req, res, next) {
  try {
    const complaintId = validateUuid(req.params.id, 'complaint id');
    const input = validateUpdateStatusInput(req.body);
    const result = await updateComplaintStatus(complaintId, req.user, input);

    res.status(200).json({
      status: 'ok',
      message: 'Complaint status updated successfully',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function getComplaintStatusHistory(req, res, next) {
  try {
    const complaintId = validateUuid(req.params.id, 'complaint id');
    const history = await getComplaintHistory(complaintId, req.user);

    res.status(200).json({
      status: 'ok',
      data: {
        complaint_id: complaintId,
        history,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function postReanalyzeComplaint(req, res, next) {
  try {
    const complaintId = validateUuid(req.params.id, 'complaint id');
    const complaint = await reanalyzeComplaint(complaintId, req.user);

    res.status(200).json({
      status: 'ok',
      message: 'Complaint reanalyzed successfully',
      data: { complaint },
    });
  } catch (err) {
    next(err);
  }
}

export async function getTrackedComplaint(req, res, next) {
  try {
    const result = await trackComplaintByCode(req.params.trackingId, req.user);
    res.status(200).json({
      status: 'ok',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}
