import { Router } from 'express';
import {
  getReviewQueue,
  getVerificationDetail,
  postAnalyzeGrievance,
  postFollowGrievance,
  postOfficialDecision,
} from '../controllers/verification.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';

const router = Router();

// AI grievance verification & duplicate screening proxy
router.post('/analyze', postAnalyzeGrievance);

// Citizen follow / supplementary note on an existing grievance
router.post('/:id/follow', authenticate, authorize('citizen'), postFollowGrievance);

// Official (officer) & HOD (admin) verification review queue and decisions
router.get(
  '/review-queue',
  authenticate,
  authorize('officer', 'admin'),
  getReviewQueue
);
router.get(
  '/:id/verification',
  authenticate,
  authorize('officer', 'admin'),
  getVerificationDetail
);
router.post(
  '/:id/decision',
  authenticate,
  authorize('officer', 'admin'),
  postOfficialDecision
);

export default router;
