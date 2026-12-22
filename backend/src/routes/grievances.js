import express from 'express';
import { optionalAuth, requireAuth, requireRole } from '../middleware/authMiddleware.js';
import { getDatabaseConfig } from '../utils/citizenStore.js';
import {
  addGrievanceFollower,
  fetchComparableGrievances,
  getGrievanceVerificationDetail,
  listReviewQueue,
  recordOfficialDecision,
} from '../utils/verificationStore.js';

const router = express.Router();

const AI_REQUEST_TIMEOUT_MS = 10000;
const VALID_OFFICIAL_DECISIONS = new Set([
  'genuine',
  'needs_info',
  'confirmed_duplicate',
  'suspicious',
  'rejected',
]);

function getAiServiceUrl() {
  return (process.env.AI_SERVICE_URL || 'http://localhost:8000').replace(/\/+$/, '');
}

// Server-to-server proxy to the Python AI verification & analysis service.
// Keeps internal AI-service URLs, credentials, and timeouts off the browser client.
router.post('/analyze', optionalAuth, async (req, res) => {
  const {
    title,
    description,
    claimed_category,
    latitude,
    longitude,
    city,
    submitted_at,
    context,
    existing_complaints,
    duplicate_threshold,
    image_metadata,
    reporter_history,
  } = req.body || {};

  if (typeof description !== 'string' || !description.trim()) {
    return res.status(400).json({
      code: 'INVALID_DESCRIPTION',
      message: 'Complaint description must be a non-empty string.',
    });
  }

  const aiPayload = { description: description.trim() };
  if (typeof title === 'string' && title.trim()) {
    aiPayload.title = title.trim();
  }
  if (typeof claimed_category === 'string' && claimed_category.trim()) {
    aiPayload.claimed_category = claimed_category.trim();
  }
  if (typeof latitude === 'number' && Number.isFinite(latitude)) {
    aiPayload.latitude = latitude;
  }
  if (typeof longitude === 'number' && Number.isFinite(longitude)) {
    aiPayload.longitude = longitude;
  }
  if (typeof city === 'string' && city.trim()) {
    aiPayload.city = city.trim();
  }
  if (typeof submitted_at === 'string' && submitted_at.trim()) {
    aiPayload.submitted_at = submitted_at.trim();
  }
  if (context && typeof context === 'object' && !Array.isArray(context)) {
    aiPayload.context = context;
  }
  if (image_metadata && typeof image_metadata === 'object' && !Array.isArray(image_metadata)) {
    aiPayload.image_metadata = image_metadata;
  }
  if (Array.isArray(reporter_history)) {
    aiPayload.reporter_history = reporter_history;
  }
  if (typeof duplicate_threshold === 'number') {
    aiPayload.duplicate_threshold = duplicate_threshold;
  }

  let comparisonSource = 'not_requested';
  if (Array.isArray(existing_complaints)) {
    aiPayload.existing_complaints = existing_complaints;
    comparisonSource = 'request_payload';
  } else if (getDatabaseConfig().configured) {
    const dbRecords = await fetchComparableGrievances({ limit: 150 });
    if (dbRecords.ok) {
      aiPayload.existing_complaints = dbRecords.records;
      comparisonSource = 'database';
    }
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), AI_REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${getAiServiceUrl()}/api/ai/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(aiPayload),
      signal: controller.signal,
    });

    let data = {};
    try {
      data = await response.json();
    } catch {
      data = {};
    }

    if (!response.ok) {
      return res.status(response.status).json({
        code: 'AI_SERVICE_ERROR',
        message: 'AI service rejected the analysis request.',
        details: data,
      });
    }

    return res.status(200).json({
      ...data,
      comparison_source: comparisonSource,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      return res.status(504).json({
        code: 'AI_SERVICE_TIMEOUT',
        message: 'AI classification and verification service timed out.',
      });
    }

    return res.status(503).json({
      code: 'AI_SERVICE_UNREACHABLE',
      message:
        'Unable to reach the Python AI service. Ensure uvicorn is running on AI_SERVICE_URL (default http://localhost:8000).',
    });
  } finally {
    clearTimeout(timeoutId);
  }
});

// Citizen follow / add supplementary info to an existing similar grievance.
router.post('/:id/follow', requireAuth, async (req, res) => {
  const complaintId = String(req.params.id || '').trim();
  if (!complaintId) {
    return res.status(400).json({
      code: 'INVALID_COMPLAINT_ID',
      message: 'A valid grievance ID is required.',
    });
  }
  const note = typeof req.body?.note === 'string' ? req.body.note : null;

  const result = await addGrievanceFollower({
    complaintId,
    citizenId: req.user.id,
    note,
  });

  if (!result.ok) {
    return res.status(result.httpStatus).json({
      code: result.code,
      message: result.message,
    });
  }

  return res.status(result.httpStatus).json({
    status: 'followed',
    follower: result.follower,
    message: 'You are now following this grievance.',
  });
});

// Official review queue (requires officer or admin role).
router.get(
  '/review-queue',
  requireAuth,
  requireRole('officer', 'admin'),
  async (req, res) => {
    const riskCategory =
      typeof req.query.risk === 'string' ? req.query.risk.trim() : null;
    const duplicatesOnly = req.query.duplicates_only === 'true';
    const limit = req.query.limit;

    const result = await listReviewQueue({ riskCategory, duplicatesOnly, limit });
    if (!result.ok) {
      return res.status(result.httpStatus).json({
        code: result.code,
        message: result.message,
      });
    }

    return res.status(200).json({
      items: result.items,
      count: result.items.length,
    });
  }
);

// Full verification detail for one grievance (requires officer or admin role).
router.get(
  '/:id/verification',
  requireAuth,
  requireRole('officer', 'admin'),
  async (req, res) => {
    const complaintId = String(req.params.id || '').trim();
    if (!complaintId) {
      return res.status(400).json({
        code: 'INVALID_COMPLAINT_ID',
        message: 'A valid grievance ID is required.',
      });
    }

    const result = await getGrievanceVerificationDetail(complaintId);
    if (!result.ok) {
      return res.status(result.httpStatus).json({
        code: result.code,
        message: result.message,
      });
    }

    return res.status(200).json(result.detail);
  }
);

// Record an official verification decision with full audit logging.
// Original complaints are NEVER silently deleted or merged.
router.post(
  '/:id/decision',
  requireAuth,
  requireRole('officer', 'admin'),
  async (req, res) => {
    const complaintId = String(req.params.id || '').trim();
    const { decision, reason, linked_complaint_id } = req.body || {};

    if (!complaintId) {
      return res.status(400).json({
        code: 'INVALID_COMPLAINT_ID',
        message: 'A valid grievance ID is required.',
      });
    }
    if (!VALID_OFFICIAL_DECISIONS.has(decision)) {
      return res.status(400).json({
        code: 'INVALID_DECISION',
        message: `Decision must be one of: ${[...VALID_OFFICIAL_DECISIONS].join(', ')}.`,
      });
    }
    if (decision === 'rejected' && (typeof reason !== 'string' || !reason.trim())) {
      return res.status(400).json({
        code: 'REASON_REQUIRED',
        message: 'A recorded reason is required when rejecting a grievance.',
      });
    }
    if (
      decision === 'confirmed_duplicate' &&
      (typeof linked_complaint_id !== 'string' || !linked_complaint_id.trim())
    ) {
      return res.status(400).json({
        code: 'LINKED_ID_REQUIRED',
        message: 'linked_complaint_id is required when confirming a duplicate.',
      });
    }

    const result = await recordOfficialDecision({
      complaintId,
      decision,
      reason: typeof reason === 'string' ? reason : null,
      linkedComplaintId:
        typeof linked_complaint_id === 'string' ? linked_complaint_id.trim() : null,
      actorId: req.user.id,
      actorRole: req.user.role,
    });

    if (!result.ok) {
      return res.status(result.httpStatus).json({
        code: result.code,
        message: result.message,
      });
    }

    return res.status(result.httpStatus).json({
      status: 'recorded',
      decision: result.decision,
      auditRecorded: result.auditRecorded,
      message: 'Official verification decision recorded in audit history.',
    });
  }
);

export default router;
