import { Router } from 'express';
import {
  getReviewQueue,
  getVerificationDetail,
  postAnalyzeGrievance,
  postFollowGrievance,
  postOfficialDecision,
} from '../controllers/verification.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { defaultOfficialAuthService } from '../services/officialAuth.service.js';

const router = Router();

/**
 * Accepts either an Official/HOD portal JWT or a Supabase Auth JWT,
 * attaching `req.user` with normalized role ('citizen' | 'officer' | 'admin').
 */
async function authenticateVerificationUser(req, res, next) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const official = await defaultOfficialAuthService.verifyOfficialToken(token);
        req.accessToken = token;
        req.user = {
          id: official.id,
          uid: official.uid,
          full_name: official.name,
          role: official.role === 'HOD' ? 'admin' : 'officer',
          department: official.department,
        };
        return next();
      } catch {
        // Fall through to Supabase Auth verification
      }
    }
  }
  return authenticate(req, res, next);
}

// AI grievance verification & duplicate screening proxy
router.post('/analyze', postAnalyzeGrievance);

// Citizen follow / supplementary note on an existing grievance
router.post('/:id/follow', authenticate, authorize('citizen'), postFollowGrievance);

// Official (officer) & HOD (admin) verification review queue and decisions
router.get(
  '/review-queue',
  authenticateVerificationUser,
  authorize('officer', 'admin'),
  getReviewQueue
);
router.get(
  '/:id/verification',
  authenticateVerificationUser,
  authorize('officer', 'admin'),
  getVerificationDetail
);
router.post(
  '/:id/decision',
  authenticateVerificationUser,
  authorize('officer', 'admin'),
  postOfficialDecision
);

export default router;
