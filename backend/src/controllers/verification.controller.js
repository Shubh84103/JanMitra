import {
  defaultVerificationService,
  VALID_OFFICIAL_DECISIONS,
} from '../services/verification.service.js';
import { validateUuid } from '../utils/complaint.validators.js';
import { AppError } from '../utils/errors.js';

export async function postAnalyzeGrievance(req, res, next) {
  try {
    const result = await defaultVerificationService.analyzeGrievanceWithAi(req.body);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function postFollowGrievance(req, res, next) {
  try {
    const complaintId = validateUuid(req.params.id, 'complaint id');
    const note = typeof req.body?.note === 'string' ? req.body.note : null;

    const follower = await defaultVerificationService.addGrievanceFollower({
      complaintId,
      citizenId: req.user.id,
      note,
    });

    res.status(201).json({
      status: 'followed',
      follower,
      message: 'You are now following this grievance.',
    });
  } catch (err) {
    next(err);
  }
}

export async function getReviewQueue(req, res, next) {
  try {
    const riskCategory =
      typeof req.query.risk === 'string' ? req.query.risk.trim() : null;
    const duplicatesOnly = req.query.duplicates_only === 'true';
    const limit = req.query.limit;

    const items = await defaultVerificationService.listReviewQueue({
      riskCategory,
      duplicatesOnly,
      limit,
    });

    res.status(200).json({
      items,
      count: items.length,
    });
  } catch (err) {
    next(err);
  }
}

export async function getVerificationDetail(req, res, next) {
  try {
    const complaintId = validateUuid(req.params.id, 'complaint id');
    const detail = await defaultVerificationService.getGrievanceVerificationDetail(
      complaintId
    );
    res.status(200).json(detail);
  } catch (err) {
    next(err);
  }
}

export async function postOfficialDecision(req, res, next) {
  try {
    const complaintId = validateUuid(req.params.id, 'complaint id');
    const { decision, reason, linked_complaint_id } = req.body || {};

    if (!VALID_OFFICIAL_DECISIONS.has(decision)) {
      throw new AppError(
        `Decision must be one of: ${[...VALID_OFFICIAL_DECISIONS].join(', ')}.`,
        400,
        'INVALID_DECISION'
      );
    }

    if (decision === 'rejected' && (typeof reason !== 'string' || !reason.trim())) {
      throw new AppError(
        'A recorded reason is required when rejecting a grievance.',
        400,
        'REASON_REQUIRED'
      );
    }

    let linkedId = null;
    if (decision === 'confirmed_duplicate') {
      if (typeof linked_complaint_id !== 'string' || !linked_complaint_id.trim()) {
        throw new AppError(
          'linked_complaint_id is required when confirming a duplicate.',
          400,
          'LINKED_ID_REQUIRED'
        );
      }
      linkedId = validateUuid(linked_complaint_id, 'linked_complaint_id');
      if (linkedId === complaintId) {
        throw new AppError(
          'linked_complaint_id must be distinct from the complaint being reviewed.',
          400,
          'INVALID_LINKED_ID'
        );
      }
    }

    const result = await defaultVerificationService.recordOfficialDecision({
      complaintId,
      decision,
      reason: typeof reason === 'string' ? reason : null,
      linkedComplaintId: linkedId,
      actorId: req.user.id,
      actorRole: req.user.role,
    });

    res.status(201).json({
      status: 'recorded',
      decision: result.decision,
      auditRecorded: result.auditRecorded,
      message: 'Official verification decision recorded in audit history.',
    });
  } catch (err) {
    next(err);
  }
}
