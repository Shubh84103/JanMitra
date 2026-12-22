import { Router } from 'express';
import {
  getHodCategories,
  getHodDashboard,
  getHodOfficialById,
} from '../controllers/officialDashboard.controller.js';
import {
  authenticateOfficial,
  authorizeOfficial,
} from '../middleware/officialAuth.middleware.js';

const router = Router();

router.use(authenticateOfficial);
router.use(authorizeOfficial('HOD'));

router.get('/dashboard', getHodDashboard);
router.get('/officials/:id', getHodOfficialById);
router.get('/categories', getHodCategories);

export default router;
