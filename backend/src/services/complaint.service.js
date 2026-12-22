import crypto from 'node:crypto';
import { supabase } from '../config/supabase.js';
import { isValidStatusTransition } from '../utils/complaint.validators.js';
import { AppError } from '../utils/errors.js';
import { createAiService } from './ai.service.js';
import { createNotificationService } from './notification.service.js';
import { createRoutingService } from './routing.service.js';

export function generateTrackingId() {
  const year = new Date().getUTCFullYear();
  const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `JM-${year}-${suffix}`;
}

export function attachTrackingId(complaint) {
  if (!complaint) return complaint;
  if (complaint.tracking_id) return complaint;
  const year = new Date(complaint.created_at || Date.now()).getUTCFullYear();
  const hex = String(complaint.id || '').replace(/-/g, '').slice(0, 8).toUpperCase();
  return {
    ...complaint,
    tracking_id: `JM-${year}-${hex}`,
  };
}

/**
 * Factory for complaint service operations. Accepts dependencies for testability.
 */
export function createComplaintService(
  db = supabase,
  notificationService = createNotificationService(db),
  aiService = createAiService(),
  routingService = createRoutingService(db)
) {
  async function findComplaintOrThrow(complaintId) {
    const { data: complaint, error } = await db
      .from('complaints')
      .select('*')
      .eq('id', complaintId)
      .maybeSingle();

    if (error) {
      throw new AppError('Failed to fetch complaint', 500, 'DATABASE_ERROR');
    }
    if (!complaint) {
      throw new AppError('Complaint not found', 404, 'COMPLAINT_NOT_FOUND');
    }
    return complaint;
  }

  async function isOfficerAssigned(complaintId, officerId) {
    const { data, error } = await db
      .from('assignments')
      .select('id')
      .eq('complaint_id', complaintId)
      .eq('officer_id', officerId)
      .limit(1);

    if (error) {
      throw new AppError('Failed to verify officer assignment', 500, 'DATABASE_ERROR');
    }
    return Array.isArray(data) && data.length > 0;
  }

  async function ensureComplaintAccess(complaint, user) {
    if (user.role === 'admin') {
      return;
    }

    if (user.role === 'citizen') {
      if (complaint.citizen_id !== user.id) {
        throw new AppError(
          'You do not have permission to access this complaint',
          403,
          'FORBIDDEN'
        );
      }
      return;
    }

    if (user.role === 'officer') {
      const assigned = await isOfficerAssigned(complaint.id, user.id);
      if (!assigned) {
        throw new AppError(
          'You are not assigned to this complaint',
          403,
          'FORBIDDEN'
        );
      }
      return;
    }

    throw new AppError('Access denied', 403, 'FORBIDDEN');
  }

  async function resolveDepartmentId(recommendedDepartment, category) {
    if (recommendedDepartment) {
      const { data: dept, error } = await db
        .from('departments')
        .select('id')
        .ilike('name', recommendedDepartment)
        .maybeSingle();

      if (!error && dept?.id) {
        return dept.id;
      }
    }

    try {
      const rec = await routingService.recommendDepartmentForCategory(category);
      if (rec?.matched && rec.recommended_department?.id) {
        return rec.recommended_department.id;
      }
    } catch (err) {
      console.warn('Department recommendation fallback failed:', err.message);
    }

    return null;
  }

  async function applyAiClassification(complaint, aiData, { changedBy = null, throwOnDbError = false } = {}) {
    const departmentId = await resolveDepartmentId(
      aiData.recommended_department,
      aiData.category
    );

    const shouldTransitionToClassified = complaint.status === 'submitted';
    const updatePayload = {
      category: aiData.category,
      priority: aiData.priority,
      department_id: departmentId,
      ai_confidence: aiData.ai_confidence,
      ai_explanation: aiData.ai_explanation,
      updated_at: new Date().toISOString(),
    };

    if (shouldTransitionToClassified) {
      updatePayload.status = 'classified';
    }

    const { data: updatedComplaint, error: updateError } = await db
      .from('complaints')
      .update(updatePayload)
      .eq('id', complaint.id)
      .select('*')
      .single();

    if (updateError || !updatedComplaint) {
      if (updateError) {
        console.error('Failed to update complaint with AI results:', {
          message: updateError.message,
          code: updateError.code,
        });
      }
      if (throwOnDbError) {
        throw new AppError('Failed to save AI classification results', 500, 'DATABASE_ERROR');
      }
      return complaint;
    }

    if (shouldTransitionToClassified) {
      const { error: historyError } = await db.from('status_history').insert({
        complaint_id: complaint.id,
        changed_by: changedBy,
        old_status: 'submitted',
        new_status: 'classified',
        remarks: 'Classified by AI service',
      });
      if (historyError) {
        console.error('Failed to record AI classification history:', historyError.message);
      }
    }

    return updatedComplaint;
  }

  async function submitComplaint(
    citizenId,
    { title, description, category = null, latitude, longitude, language }
  ) {
    const trackingId = generateTrackingId();
    const insertPayload = {
      citizen_id: citizenId,
      title,
      description,
      latitude,
      longitude,
      language,
      status: 'submitted',
      tracking_id: trackingId,
    };
    if (category) {
      insertPayload.category = category;
    }

    let { data: complaint, error } = await db
      .from('complaints')
      .insert(insertPayload)
      .select('*')
      .single();

    // Graceful fallback if migration 004 (tracking_id column) hasn't been applied yet
    if (
      error &&
      (error.code === '42703' ||
        error.code === 'PGRST204' ||
        String(error.message || '').toLowerCase().includes('tracking_id'))
    ) {
      const { tracking_id: _omitted, ...fallbackPayload } = insertPayload;
      const retry = await db
        .from('complaints')
        .insert(fallbackPayload)
        .select('*')
        .single();
      complaint = retry.data;
      error = retry.error;
    }

    if (error || !complaint) {
      if (error) {
        console.error('Supabase complaint insert failed:', {
          message: error.message,
          code: error.code,
          details: error.details,
          hint: error.hint,
        });
      }
      throw new AppError('Failed to submit complaint', 500, 'COMPLAINT_CREATION_FAILED');
    }

    const { error: historyError } = await db.from('status_history').insert({
      complaint_id: complaint.id,
      changed_by: citizenId,
      old_status: null,
      new_status: 'submitted',
      remarks: 'Complaint submitted',
    });

    if (historyError) {
      console.error('Failed to record initial status history:', historyError.message);
    }

    await notificationService.notifyComplaintSubmitted({
      citizen_id: citizenId,
      complaint_id: complaint.id,
      title: complaint.title,
    });

    const aiResult = await aiService.classifyComplaint({
      complaint_id: complaint.id,
      title: complaint.title,
      description: complaint.description,
      language: complaint.language,
    });

    if (!aiResult.ok) {
      console.warn('AI classification unavailable; complaint kept in submitted state:', {
        complaint_id: complaint.id,
        reason: aiResult.reason,
        message: aiResult.message,
      });
      return attachTrackingId(complaint);
    }

    const enriched = await applyAiClassification(complaint, aiResult.data, {
      changedBy: null,
      throwOnDbError: false,
    });
    return attachTrackingId(enriched);
  }

  async function reanalyzeComplaint(complaintId, adminUser) {
    if (adminUser.role !== 'admin') {
      throw new AppError('Only admins can reanalyze complaints', 403, 'FORBIDDEN');
    }

    const complaint = await findComplaintOrThrow(complaintId);

    const aiResult = await aiService.classifyComplaint({
      complaint_id: complaint.id,
      title: complaint.title,
      description: complaint.description,
      language: complaint.language,
    });

    if (!aiResult.ok) {
      throw new AppError(
        'AI service is unavailable or returned an invalid classification response',
        503,
        'AI_SERVICE_UNAVAILABLE',
        { reason: aiResult.reason }
      );
    }

    return applyAiClassification(complaint, aiResult.data, {
      changedBy: adminUser.id,
      throwOnDbError: true,
    });
  }

  async function listComplaints(user, { page, limit, status }) {
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    let assignedComplaintIds = null;
    if (user.role === 'officer') {
      const { data: assignments, error: assignError } = await db
        .from('assignments')
        .select('complaint_id')
        .eq('officer_id', user.id);

      if (assignError) {
        throw new AppError('Failed to fetch officer assignments', 500, 'DATABASE_ERROR');
      }

      assignedComplaintIds = [...new Set((assignments || []).map((a) => a.complaint_id))];
      if (assignedComplaintIds.length === 0) {
        return {
          complaints: [],
          pagination: { page, limit, total: 0, totalPages: 0 },
        };
      }
    }

    let query = db.from('complaints').select('*', { count: 'exact' });

    if (user.role === 'citizen') {
      query = query.eq('citizen_id', user.id);
    } else if (user.role === 'officer') {
      query = query.in('id', assignedComplaintIds);
    } else if (user.role !== 'admin') {
      throw new AppError('Access denied', 403, 'FORBIDDEN');
    }

    if (status) {
      query = query.eq('status', status);
    }

    const { data: complaints, error, count } = await query
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('Supabase listComplaints failed:', {
        message: error.message,
        code: error.code,
        details: error.details,
        hint: error.hint,
      });
      throw new AppError('Failed to fetch complaints', 500, 'DATABASE_ERROR');
    }

    const total = count ?? 0;
    return {
      complaints: (complaints || []).map(attachTrackingId),
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async function getComplaintById(complaintId, user) {
    const complaint = await findComplaintOrThrow(complaintId);
    await ensureComplaintAccess(complaint, user);

    let resolution = null;
    try {
      const { data: resRow, error: resErr } = await db
        .from('complaint_resolutions')
        .select('*')
        .eq('complaint_id', complaintId)
        .maybeSingle();
      if (!resErr && resRow) {
        resolution = resRow;
      }
    } catch {
      // Ignore if complaint_resolutions table is not yet migrated
    }

    return attachTrackingId(resolution ? { ...complaint, resolution } : complaint);
  }

  async function updateComplaintStatus(
    complaintId,
    user,
    {
      status: nextStatus,
      remarks,
      resolution_description = null,
      action_taken = null,
      after_photo_url = null,
      department_name = null,
    }
  ) {
    if (user.role !== 'officer' && user.role !== 'admin') {
      throw new AppError(
        'Only assigned officers or admins can update complaint status',
        403,
        'FORBIDDEN'
      );
    }

    const complaint = await findComplaintOrThrow(complaintId);

    if (user.role === 'officer') {
      await ensureComplaintAccess(complaint, user);
    }

    if (complaint.status === nextStatus) {
      throw new AppError(
        `Complaint is already in '${nextStatus}' status`,
        400,
        'INVALID_STATUS_TRANSITION'
      );
    }

    if (!isValidStatusTransition(complaint.status, nextStatus)) {
      throw new AppError(
        `Cannot transition complaint status from '${complaint.status}' to '${nextStatus}'`,
        400,
        'INVALID_STATUS_TRANSITION'
      );
    }

    const { data: updatedComplaint, error: updateError } = await db
      .from('complaints')
      .update({
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', complaintId)
      .eq('status', complaint.status)
      .select('*')
      .single();

    if (updateError || !updatedComplaint) {
      if (updateError) {
        console.error('Supabase complaint status update failed:', {
          message: updateError.message,
          code: updateError.code,
          details: updateError.details,
          hint: updateError.hint,
        });
      }
      throw new AppError('Failed to update complaint status', 500, 'DATABASE_ERROR');
    }

    const { data: historyEntry, error: historyError } = await db
      .from('status_history')
      .insert({
        complaint_id: complaintId,
        changed_by: user.id,
        old_status: complaint.status,
        new_status: nextStatus,
        remarks: remarks ?? null,
      })
      .select('*')
      .single();

    if (historyError || !historyEntry) {
      if (historyError) {
        console.error('Supabase status_history insert failed:', {
          message: historyError.message,
          code: historyError.code,
          details: historyError.details,
          hint: historyError.hint,
        });
      }
      throw new AppError(
        'Complaint status updated, but failed to record status history',
        500,
        'HISTORY_RECORD_FAILED'
      );
    }

    await notificationService.notifyComplaintStatusUpdated({
      citizen_id: complaint.citizen_id,
      complaint_id: complaintId,
      title: complaint.title,
      new_status: nextStatus,
    });

    let resolution = null;
    if (nextStatus === 'resolved') {
      try {
        const { data: resRow, error: resErr } = await db
          .from('complaint_resolutions')
          .upsert(
            {
              complaint_id: complaintId,
              resolved_by: user.id,
              department_id: updatedComplaint.department_id || null,
              department_name: department_name || updatedComplaint.category || null,
              action_taken: action_taken || remarks || null,
              resolution_description: resolution_description || remarks || 'Complaint resolved',
              after_photo_url: after_photo_url || null,
              verification_status: 'verified',
              resolved_at: new Date().toISOString(),
            },
            { onConflict: 'complaint_id' }
          )
          .select('*')
          .single();

        if (!resErr && resRow) {
          resolution = resRow;
        }
      } catch {
        // Non-blocking if migration 006 has not been applied yet
      }
    }

    return {
      complaint: attachTrackingId(resolution ? { ...updatedComplaint, resolution } : updatedComplaint),
      history_entry: historyEntry,
    };
  }

  async function getComplaintHistory(complaintId, user) {
    const complaint = await findComplaintOrThrow(complaintId);
    await ensureComplaintAccess(complaint, user);

    const { data: history, error } = await db
      .from('status_history')
      .select('*')
      .eq('complaint_id', complaintId)
      .order('created_at', { ascending: true });

    if (error) {
      throw new AppError('Failed to fetch complaint history', 500, 'DATABASE_ERROR');
    }

    return history || [];
  }

  async function trackComplaintByCode(trackingCode, user) {
    const normalized = String(trackingCode || '').trim().toUpperCase();
    if (!normalized) {
      throw new AppError('Tracking ID is required', 400, 'VALIDATION_ERROR');
    }

    let query = db.from('complaints').select('*');
    if (user.role === 'citizen') {
      query = query.eq('citizen_id', user.id);
    }

    const { data: rows, error } = await query.order('created_at', { ascending: false });
    if (error) {
      throw new AppError('Failed to search complaint', 500, 'DATABASE_ERROR');
    }

    const enrichedRows = (rows || []).map(attachTrackingId);
    const match = enrichedRows.find(
      (c) =>
        String(c.tracking_id || '').toUpperCase() === normalized ||
        String(c.id || '').toUpperCase() === normalized
    );

    if (!match) {
      throw new AppError(
        `No grievance found with tracking ID '${normalized}'`,
        404,
        'COMPLAINT_NOT_FOUND'
      );
    }

    await ensureComplaintAccess(match, user);

    const { data: history } = await db
      .from('status_history')
      .select('*')
      .eq('complaint_id', match.id)
      .order('created_at', { ascending: true });

    let resolution = null;
    try {
      const { data: resRow, error: resErr } = await db
        .from('complaint_resolutions')
        .select('*')
        .eq('complaint_id', match.id)
        .maybeSingle();
      if (!resErr && resRow) {
        resolution = resRow;
      }
    } catch {
      // Ignore if complaint_resolutions table is not yet migrated
    }

    return {
      complaint: resolution ? { ...match, resolution } : match,
      history: history || [],
    };
  }

  return {
    submitComplaint,
    reanalyzeComplaint,
    listComplaints,
    getComplaintById,
    updateComplaintStatus,
    getComplaintHistory,
    trackComplaintByCode,
  };
}

const defaultService = createComplaintService();

export const submitComplaint = defaultService.submitComplaint;
export const reanalyzeComplaint = defaultService.reanalyzeComplaint;
export const listComplaints = defaultService.listComplaints;
export const getComplaintById = defaultService.getComplaintById;
export const updateComplaintStatus = defaultService.updateComplaintStatus;
export const getComplaintHistory = defaultService.getComplaintHistory;
export const trackComplaintByCode = defaultService.trackComplaintByCode;
