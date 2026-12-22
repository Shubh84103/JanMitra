import {
  getUnreadCount,
  listNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from '../services/notification.service.js';
import { validateUuid } from '../utils/complaint.validators.js';
import { validateNotificationListQuery } from '../utils/notification.validators.js';

export async function getNotifications(req, res, next) {
  try {
    const query = validateNotificationListQuery(req.query);
    const result = await listNotifications(req.user.id, query);

    res.status(200).json({
      status: 'ok',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function getUnreadNotificationCount(req, res, next) {
  try {
    const result = await getUnreadCount(req.user.id);

    res.status(200).json({
      status: 'ok',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function patchMarkNotificationRead(req, res, next) {
  try {
    const notificationId = validateUuid(req.params.id, 'notification id');
    const notification = await markNotificationAsRead(notificationId, req.user.id);

    res.status(200).json({
      status: 'ok',
      message: 'Notification marked as read',
      data: { notification },
    });
  } catch (err) {
    next(err);
  }
}

export async function patchMarkAllNotificationsRead(req, res, next) {
  try {
    const result = await markAllNotificationsAsRead(req.user.id);

    res.status(200).json({
      status: 'ok',
      message: 'All unread notifications marked as read',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}
