import { supabase } from '../config/supabase.js';
import { AppError } from '../utils/errors.js';

/**
 * Factory for notification service operations.
 * Notification creation failures are logged safely and never roll back parent operations.
 */
export function createNotificationService(db = supabase) {
  async function createNotification({ user_id, complaint_id = null, message }) {
    try {
      if (!user_id || !message) {
        return null;
      }

      // Prevent duplicate unread notifications for the same event/retry
      let dupQuery = db
        .from('notifications')
        .select('id, user_id, complaint_id, message, is_read, created_at')
        .eq('user_id', user_id)
        .eq('message', message)
        .eq('is_read', false);

      if (complaint_id) {
        dupQuery = dupQuery.eq('complaint_id', complaint_id);
      }

      const { data: existing, error: dupError } = await dupQuery.limit(1);
      if (!dupError && Array.isArray(existing) && existing.length > 0) {
        return existing[0];
      }

      const { data: created, error } = await db
        .from('notifications')
        .insert({
          user_id,
          complaint_id,
          message,
          is_read: false,
        })
        .select('id, user_id, complaint_id, message, is_read, created_at')
        .single();

      if (error) {
        console.error('Failed to create notification:', {
          message: error.message,
          code: error.code,
        });
        return null;
      }

      return created;
    } catch (err) {
      console.error('Unexpected notification creation error:', err.message);
      return null;
    }
  }

  async function notifyComplaintSubmitted({ citizen_id, complaint_id, title }) {
    return createNotification({
      user_id: citizen_id,
      complaint_id,
      message: `Your complaint "${title}" has been submitted.`,
    });
  }

  async function notifyComplaintAssigned({ officer_id, complaint_id, title }) {
    return createNotification({
      user_id: officer_id,
      complaint_id,
      message: `A new complaint "${title}" has been assigned to you.`,
    });
  }

  async function notifyComplaintReassigned({
    new_officer_id,
    previous_officer_id,
    complaint_id,
    title,
  }) {
    const newOfficerNotification = await createNotification({
      user_id: new_officer_id,
      complaint_id,
      message: `Complaint "${title}" has been assigned to you.`,
    });

    let previousOfficerNotification = null;
    if (previous_officer_id && previous_officer_id !== new_officer_id) {
      previousOfficerNotification = await createNotification({
        user_id: previous_officer_id,
        complaint_id,
        message: `Complaint "${title}" has been reassigned to another officer.`,
      });
    }

    return { newOfficerNotification, previousOfficerNotification };
  }

  async function notifyComplaintStatusUpdated({
    citizen_id,
    complaint_id,
    title,
    new_status,
  }) {
    const message =
      new_status === 'resolved'
        ? `Your complaint "${title}" has been resolved.`
        : `Your complaint "${title}" status has been updated to '${new_status}'.`;

    return createNotification({
      user_id: citizen_id,
      complaint_id,
      message,
    });
  }

  async function listNotifications(userId, { page, limit, is_read }) {
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    let query = db
      .from('notifications')
      .select('id, user_id, complaint_id, message, is_read, created_at', {
        count: 'exact',
      })
      .eq('user_id', userId);

    if (is_read !== null) {
      query = query.eq('is_read', is_read);
    }

    const { data, error, count } = await query
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      throw new AppError('Failed to fetch notifications', 500, 'DATABASE_ERROR');
    }

    const total = count ?? 0;
    return {
      notifications: data || [],
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async function getUnreadCount(userId) {
    const { count, error } = await db
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_read', false);

    if (error) {
      throw new AppError('Failed to fetch unread notification count', 500, 'DATABASE_ERROR');
    }

    return { unread_count: count ?? 0 };
  }

  async function markNotificationAsRead(notificationId, userId) {
    const { data: existing, error: fetchError } = await db
      .from('notifications')
      .select('id, user_id, complaint_id, message, is_read, created_at')
      .eq('id', notificationId)
      .eq('user_id', userId)
      .maybeSingle();

    if (fetchError) {
      throw new AppError('Failed to fetch notification', 500, 'DATABASE_ERROR');
    }
    if (!existing) {
      throw new AppError('Notification not found', 404, 'NOTIFICATION_NOT_FOUND');
    }

    if (existing.is_read) {
      return existing;
    }

    const { data: updated, error: updateError } = await db
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notificationId)
      .eq('user_id', userId)
      .select('id, user_id, complaint_id, message, is_read, created_at')
      .single();

    if (updateError || !updated) {
      throw new AppError('Failed to mark notification as read', 500, 'DATABASE_ERROR');
    }

    return updated;
  }

  async function markAllNotificationsAsRead(userId) {
    const { data, error } = await db
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .eq('is_read', false)
      .select('id');

    if (error) {
      throw new AppError(
        'Failed to mark all notifications as read',
        500,
        'DATABASE_ERROR'
      );
    }

    return { updated_count: Array.isArray(data) ? data.length : 0 };
  }

  return {
    createNotification,
    notifyComplaintSubmitted,
    notifyComplaintAssigned,
    notifyComplaintReassigned,
    notifyComplaintStatusUpdated,
    listNotifications,
    getUnreadCount,
    markNotificationAsRead,
    markAllNotificationsAsRead,
  };
}

const defaultService = createNotificationService();

export const createNotification = defaultService.createNotification;
export const notifyComplaintSubmitted = defaultService.notifyComplaintSubmitted;
export const notifyComplaintAssigned = defaultService.notifyComplaintAssigned;
export const notifyComplaintReassigned = defaultService.notifyComplaintReassigned;
export const notifyComplaintStatusUpdated = defaultService.notifyComplaintStatusUpdated;
export const listNotifications = defaultService.listNotifications;
export const getUnreadCount = defaultService.getUnreadCount;
export const markNotificationAsRead = defaultService.markNotificationAsRead;
export const markAllNotificationsAsRead = defaultService.markAllNotificationsAsRead;
