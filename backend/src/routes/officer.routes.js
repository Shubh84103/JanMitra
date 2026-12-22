import { Router } from 'express';
import { getOfficers } from '../controllers/assignment.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

router.get('/', authorize('admin'), getOfficers);

export default router;
