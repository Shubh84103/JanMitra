import { Router } from 'express';
import {
  getDepartment,
  getDepartments,
  getRecommendedDepartment,
  patchDepartment,
  postDepartment,
  removeDepartment,
} from '../controllers/department.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

router.get('/', authorize('citizen', 'officer', 'admin'), getDepartments);
router.get('/recommend', authorize('citizen', 'officer', 'admin'), getRecommendedDepartment);
router.get('/:id', authorize('citizen', 'officer', 'admin'), getDepartment);
router.post('/', authorize('admin'), postDepartment);
router.patch('/:id', authorize('admin'), patchDepartment);
router.delete('/:id', authorize('admin'), removeDepartment);

export default router;
