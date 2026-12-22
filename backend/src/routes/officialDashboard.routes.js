import { Router } from 'express';
import {
  getOfficialComplaints,
  getOfficialWorkers,
  patchOfficialComplaintStatus,
  patchOfficialWorkerAvailability,
} from '../controllers/officialDashboard.controller.js';
import {
  authenticateOfficial,
  authorizeOfficial,
} from '../middleware/officialAuth.middleware.js';

const router = Router();

router.use(authenticateOfficial);
router.use(authorizeOfficial('OFFICIAL', 'HOD'));

router.get('/complaints', getOfficialComplaints);
router.patch('/complaints/:id/status', patchOfficialComplaintStatus);
router.get('/workers', getOfficialWorkers);
router.patch('/workers/:id/availability', patchOfficialWorkerAvailability);

export default router;
