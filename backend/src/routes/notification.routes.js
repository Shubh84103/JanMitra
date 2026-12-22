import { Router } from 'express';
import {
  getNotifications,
  getUnreadNotificationCount,
  patchMarkAllNotificationsRead,
  patchMarkNotificationRead,
} from '../controllers/notification.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);
router.use(authorize('citizen', 'officer', 'admin'));

router.get('/', getNotifications);
router.get('/unread-count', getUnreadNotificationCount);
router.patch('/read-all', patchMarkAllNotificationsRead);
router.patch('/:id/read', patchMarkNotificationRead);

export default router;
