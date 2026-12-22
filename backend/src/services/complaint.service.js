import { supabase } from '../config/supabase.js';
import { isValidStatusTransition } from '../utils/complaint.validators.js';
import { AppError } from '../utils/errors.js';
import { createAiService } from './ai.service.js';
import { createNotificationService } from './notification.service.js';
import { createRoutingService } from './routing.service.js';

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

  async function submitComplaint(citizenId, { title, description, latitude, longitude, language }) {
    const { data: complaint, error } = await db
      .from('complaints')
      .insert({
        citizen_id: citizenId,
        title,
        description,
        latitude,
        longitude,
        language,
        status: 'submitted',
      })
      .select('*')
      .single();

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
      return complaint;
    }

    return applyAiClassification(complaint, aiResult.data, {
      changedBy: null,
      throwOnDbError: false,
    });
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
      complaints: complaints || [],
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
    return complaint;
  }

  async function updateComplaintStatus(complaintId, user, { status: nextStatus, remarks }) {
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

    return {
      complaint: updatedComplaint,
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

  return {
    submitComplaint,
    reanalyzeComplaint,
    listComplaints,
    getComplaintById,
    updateComplaintStatus,
    getComplaintHistory,
  };
}

const defaultService = createComplaintService();

export const submitComplaint = defaultService.submitComplaint;
export const reanalyzeComplaint = defaultService.reanalyzeComplaint;
export const listComplaints = defaultService.listComplaints;
export const getComplaintById = defaultService.getComplaintById;
export const updateComplaintStatus = defaultService.updateComplaintStatus;
export const getComplaintHistory = defaultService.getComplaintHistory;
