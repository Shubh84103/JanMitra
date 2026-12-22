import { Router } from 'express';
import {
  fetchCategoryDistribution,
  fetchComplaintTrends,
  fetchDepartmentAnalytics,
  fetchOverview,
  fetchPriorityDistribution,
  fetchResolutionTime,
  fetchStatusDistribution,
} from '../controllers/analytics.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);
router.use(authorize('admin'));

router.get('/overview', fetchOverview);
router.get('/status', fetchStatusDistribution);
router.get('/categories', fetchCategoryDistribution);
router.get('/priorities', fetchPriorityDistribution);
router.get('/departments', fetchDepartmentAnalytics);
router.get('/trends', fetchComplaintTrends);
router.get('/resolution-time', fetchResolutionTime);

export default router;
