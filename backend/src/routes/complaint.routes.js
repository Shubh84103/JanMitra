import { Router } from 'express';
import { postAssignComplaint } from '../controllers/assignment.controller.js';
import {
  createComplaint,
  getComplaint,
  getComplaints,
  getComplaintStatusHistory,
  getTrackedComplaint,
  patchComplaintStatus,
  postReanalyzeComplaint,
} from '../controllers/complaint.controller.js';
import { patchComplaintDepartment } from '../controllers/department.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

router.post('/', authorize('citizen'), createComplaint);
router.get('/', authorize('citizen', 'officer', 'admin'), getComplaints);
router.get('/track/:trackingId', authorize('citizen', 'officer', 'admin'), getTrackedComplaint);
router.get('/:id', authorize('citizen', 'officer', 'admin'), getComplaint);
router.post('/:id/assign', authorize('admin'), postAssignComplaint);
router.post('/:id/reanalyze', authorize('admin'), postReanalyzeComplaint);
router.patch('/:id/department', authorize('admin'), patchComplaintDepartment);
router.patch('/:id/status', authorize('officer', 'admin'), patchComplaintStatus);
router.get('/:id/history', authorize('citizen', 'officer', 'admin'), getComplaintStatusHistory);

export default router;
