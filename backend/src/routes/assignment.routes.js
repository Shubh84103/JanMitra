import { Router } from 'express';
import {
  getAssignment,
  getAssignments,
  patchReassignComplaint,
} from '../controllers/assignment.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

router.get('/', authorize('officer', 'admin'), getAssignments);
router.get('/:id', authorize('officer', 'admin'), getAssignment);
router.patch('/:id/reassign', authorize('admin'), patchReassignComplaint);

export default router;
