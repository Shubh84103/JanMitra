import { supabase } from '../config/supabase.js';
import { AppError } from '../utils/errors.js';
import { createNotificationService } from './notification.service.js';

const NON_ASSIGNABLE_STATUSES = ['closed', 'rejected'];

/**
 * Factory for assignment service operations. Accepts a Supabase client for testability.
 */
export function createAssignmentService(
  db = supabase,
  notificationService = createNotificationService(db)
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

  async function findOfficerOrThrow(officerId) {
    const { data: profile, error } = await db
      .from('profiles')
      .select('id, full_name, phone, role, created_at')
      .eq('id', officerId)
      .maybeSingle();

    if (error) {
      throw new AppError('Failed to verify officer profile', 500, 'DATABASE_ERROR');
    }
    if (!profile) {
      throw new AppError('Selected officer does not exist', 404, 'OFFICER_NOT_FOUND');
    }
    if (profile.role !== 'officer') {
      throw new AppError(
        'Selected user does not have the officer role',
        400,
        'INVALID_OFFICER_ROLE'
      );
    }
    return profile;
  }

  async function findAssignmentOrThrow(assignmentId) {
    const { data: assignment, error } = await db
      .from('assignments')
      .select('*')
      .eq('id', assignmentId)
      .maybeSingle();

    if (error) {
      throw new AppError('Failed to fetch assignment', 500, 'DATABASE_ERROR');
    }
    if (!assignment) {
      throw new AppError('Assignment not found', 404, 'ASSIGNMENT_NOT_FOUND');
    }
    return assignment;
  }

  async function assignComplaint(complaintId, adminUser, { officer_id, remarks }) {
    if (adminUser.role !== 'admin') {
      throw new AppError('Only admins can assign complaints', 403, 'FORBIDDEN');
    }

    const complaint = await findComplaintOrThrow(complaintId);

    if (NON_ASSIGNABLE_STATUSES.includes(complaint.status)) {
      throw new AppError(
        `Cannot assign a complaint in '${complaint.status}' status`,
        400,
        'INVALID_STATUS_TRANSITION'
      );
    }

    await findOfficerOrThrow(officer_id);

    const { data: existingAssignment, error: existingErr } = await db
      .from('assignments')
      .select('*')
      .eq('complaint_id', complaintId)
      .maybeSingle();

    if (existingErr) {
      throw new AppError('Failed to check existing assignment', 500, 'DATABASE_ERROR');
    }

    if (existingAssignment) {
      throw new AppError(
        'Complaint is already assigned. Use the reassign endpoint to change the officer.',
        409,
        'ASSIGNMENT_ALREADY_EXISTS'
      );
    }

    const { data: assignment, error: insertErr } = await db
      .from('assignments')
      .insert({
        complaint_id: complaintId,
        officer_id,
        assigned_by: adminUser.id,
      })
      .select('*')
      .single();

    if (insertErr || !assignment) {
      if (insertErr) {
        console.error('Supabase assignment insert failed:', {
          message: insertErr.message,
          code: insertErr.code,
          details: insertErr.details,
          hint: insertErr.hint,
        });
      }
      throw new AppError('Failed to create assignment', 500, 'ASSIGNMENT_CREATION_FAILED');
    }

    let updatedComplaint = complaint;
    if (complaint.status === 'submitted' || complaint.status === 'classified') {
      const { data: nextComplaint, error: updateErr } = await db
        .from('complaints')
        .update({
          status: 'assigned',
          updated_at: new Date().toISOString(),
        })
        .eq('id', complaintId)
        .select('*')
        .single();

      if (updateErr || !nextComplaint) {
        throw new AppError(
          'Assignment created, but failed to update complaint status',
          500,
          'DATABASE_ERROR'
        );
      }

      updatedComplaint = nextComplaint;

      const { error: historyErr } = await db.from('status_history').insert({
        complaint_id: complaintId,
        changed_by: adminUser.id,
        old_status: complaint.status,
        new_status: 'assigned',
        remarks: remarks ?? 'Complaint assigned to officer',
      });

      if (historyErr) {
        console.error('Failed to record assignment status history:', historyErr.message);
      }
    }

    await notificationService.notifyComplaintAssigned({
      officer_id,
      complaint_id: complaintId,
      title: complaint.title,
    });

    return { assignment, complaint: updatedComplaint };
  }

  async function reassignComplaint(assignmentId, adminUser, { officer_id, remarks }) {
    if (adminUser.role !== 'admin') {
      throw new AppError('Only admins can reassign complaints', 403, 'FORBIDDEN');
    }

    const assignment = await findAssignmentOrThrow(assignmentId);
    const complaint = await findComplaintOrThrow(assignment.complaint_id);

    if (NON_ASSIGNABLE_STATUSES.includes(complaint.status)) {
      throw new AppError(
        `Cannot reassign a complaint in '${complaint.status}' status`,
        400,
        'INVALID_STATUS_TRANSITION'
      );
    }

    if (assignment.officer_id === officer_id) {
      throw new AppError(
        'Complaint is already assigned to this officer',
        400,
        'DUPLICATE_ASSIGNMENT'
      );
    }

    await findOfficerOrThrow(officer_id);

    const { data: updatedAssignment, error: updateErr } = await db
      .from('assignments')
      .update({
        officer_id,
        assigned_by: adminUser.id,
        assigned_at: new Date().toISOString(),
      })
      .eq('id', assignmentId)
      .select('*')
      .single();

    if (updateErr || !updatedAssignment) {
      throw new AppError('Failed to reassign complaint', 500, 'DATABASE_ERROR');
    }

    const { error: historyErr } = await db.from('status_history').insert({
      complaint_id: complaint.id,
      changed_by: adminUser.id,
      old_status: complaint.status,
      new_status: complaint.status,
      remarks: remarks ?? 'Complaint reassigned to another officer',
    });

    if (historyErr) {
      console.error('Failed to record reassignment history:', historyErr.message);
    }

    await notificationService.notifyComplaintReassigned({
      new_officer_id: officer_id,
      previous_officer_id: assignment.officer_id,
      complaint_id: complaint.id,
      title: complaint.title,
    });

    return { assignment: updatedAssignment };
  }

  async function listAssignments(user, { page, limit, officer_id, complaint_id }) {
    if (user.role !== 'officer' && user.role !== 'admin') {
      throw new AppError('Access denied', 403, 'FORBIDDEN');
    }

    const from = (page - 1) * limit;
    const to = from + limit - 1;

    let query = db.from('assignments').select('*', { count: 'exact' });

    if (user.role === 'officer') {
      query = query.eq('officer_id', user.id);
    } else if (officer_id) {
      query = query.eq('officer_id', officer_id);
    }

    if (complaint_id) {
      query = query.eq('complaint_id', complaint_id);
    }

    const { data: assignments, error, count } = await query
      .order('assigned_at', { ascending: false })
      .range(from, to);

    if (error) {
      throw new AppError('Failed to fetch assignments', 500, 'DATABASE_ERROR');
    }

    const total = count ?? 0;
    return {
      assignments: assignments || [],
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async function getAssignmentById(assignmentId, user) {
    if (user.role !== 'officer' && user.role !== 'admin') {
      throw new AppError('Access denied', 403, 'FORBIDDEN');
    }

    const assignment = await findAssignmentOrThrow(assignmentId);

    if (user.role === 'officer' && assignment.officer_id !== user.id) {
      throw new AppError(
        'You do not have permission to view this assignment',
        403,
        'FORBIDDEN'
      );
    }

    return assignment;
  }

  async function listOfficers(user, { page, limit }) {
    if (user.role !== 'admin') {
      throw new AppError('Only admins can list officers', 403, 'FORBIDDEN');
    }

    const from = (page - 1) * limit;
    const to = from + limit - 1;

    const { data: officers, error, count } = await db
      .from('profiles')
      .select('id, full_name, phone, role, created_at', { count: 'exact' })
      .eq('role', 'officer')
      .order('full_name', { ascending: true })
      .range(from, to);

    if (error) {
      throw new AppError('Failed to fetch officers', 500, 'DATABASE_ERROR');
    }

    const total = count ?? 0;
    return {
      officers: officers || [],
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  return {
    assignComplaint,
    reassignComplaint,
    listAssignments,
    getAssignmentById,
    listOfficers,
  };
}

const defaultService = createAssignmentService();

export const assignComplaint = defaultService.assignComplaint;
export const reassignComplaint = defaultService.reassignComplaint;
export const listAssignments = defaultService.listAssignments;
export const getAssignmentById = defaultService.getAssignmentById;
export const listOfficers = defaultService.listOfficers;
