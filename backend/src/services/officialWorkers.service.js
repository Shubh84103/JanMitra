import { supabase } from '../config/supabase.js';
import { AppError } from '../utils/errors.js';
import { attachTrackingId } from './complaint.service.js';

export const ALLOWED_WORKER_AVAILABILITY = [
  'Available',
  'Assigned',
  'On Duty',
  'On Leave',
  'Inactive',
];

function normalizeText(value) {
  return String(value || '')
    .trim()
    .toLowerCase();
}

function matchesDepartmentAndArea(worker, official) {
  const workerDept = normalizeText(worker.department);
  const officialDept = normalizeText(official.department);
  if (officialDept && workerDept !== officialDept) {
    return false;
  }

  // HODs oversee the whole department; Officials are scoped to their assigned_area when set.
  if (official.role === 'OFFICIAL' && official.assigned_area) {
    const workerArea = normalizeText(worker.assigned_area);
    const officialArea = normalizeText(official.assigned_area);
    if (
      workerArea &&
      officialArea &&
      !workerArea.includes(officialArea) &&
      !officialArea.includes(workerArea)
    ) {
      return false;
    }
  }

  return true;
}

export function createOfficialWorkersService(db = supabase) {
  async function listDepartmentWorkers(
    official,
    { search = '', designation = '', availability = '', area = '' } = {}
  ) {
    const { data: rows, error } = await db
      .from('department_workers')
      .select('*')
      .order('name', { ascending: true });

    if (error) {
      if (error.code === 'PGRST205' || error.code === '42P01') {
        throw new AppError(
          'Workers table is not initialized. Execute migration 008_department_workers.sql.',
          503,
          'WORKERS_TABLE_NOT_INITIALIZED'
        );
      }
      throw new AppError('Failed to fetch department workers', 500, 'DATABASE_ERROR');
    }

    const scopedWorkers = (rows || []).filter((w) =>
      matchesDepartmentAndArea(w, official)
    );

    const workerIds = scopedWorkers.map((w) => w.id);
    const assignmentsByWorker = new Map();

    if (workerIds.length > 0) {
      const { data: assignments, error: assignErr } = await db
        .from('worker_assignments')
        .select('*')
        .in('worker_id', workerIds)
        .order('assigned_at', { ascending: false });

      if (!assignErr && Array.isArray(assignments) && assignments.length > 0) {
        const complaintIds = [
          ...new Set(assignments.map((a) => a.complaint_id).filter(Boolean)),
        ];
        const complaintsMap = new Map();

        if (complaintIds.length > 0) {
          const { data: complaints } = await db
            .from('complaints')
            .select('id, title, status, priority, created_at')
            .in('id', complaintIds);

          for (const c of complaints || []) {
            complaintsMap.set(c.id, attachTrackingId(c));
          }
        }

        for (const a of assignments) {
          const complaint = complaintsMap.get(a.complaint_id) || null;
          const entry = {
            id: a.id,
            complaint_id: a.complaint_id,
            tracking_id: complaint?.tracking_id || null,
            complaint_title: complaint?.title || 'Grievance',
            complaint_status: complaint?.status || null,
            priority: complaint?.priority || null,
            assigned_at: a.assigned_at,
            completed_at: a.completed_at,
            task_progress: a.task_progress || null,
            status: a.status,
          };
          if (!assignmentsByWorker.has(a.worker_id)) {
            assignmentsByWorker.set(a.worker_id, []);
          }
          assignmentsByWorker.get(a.worker_id).push(entry);
        }
      }
    }

    const enrichedWorkers = scopedWorkers.map((w) => {
      const allAssignments = assignmentsByWorker.get(w.id) || [];
      const activeAssignments = allAssignments.filter((a) => a.status === 'active');
      const completedAssignments = allAssignments.filter((a) => a.status === 'completed');

      return {
        ...w,
        active_grievance_count: activeAssignments.length,
        current_grievance_id: activeAssignments[0]?.tracking_id || null,
        active_assignments: activeAssignments,
        completed_assignments: completedAssignments,
      };
    });

    const statistics = {
      total_workers: enrichedWorkers.length,
      available_workers: enrichedWorkers.filter(
        (w) => w.availability_status === 'Available'
      ).length,
      assigned_workers: enrichedWorkers.filter(
        (w) => w.availability_status === 'Assigned'
      ).length,
      on_duty_workers: enrichedWorkers.filter(
        (w) => w.availability_status === 'On Duty'
      ).length,
      on_leave_workers: enrichedWorkers.filter(
        (w) => w.availability_status === 'On Leave'
      ).length,
      inactive_workers: enrichedWorkers.filter(
        (w) => w.availability_status === 'Inactive'
      ).length,
    };

    const designations = [
      ...new Set(enrichedWorkers.map((w) => w.designation).filter(Boolean)),
    ].sort();
    const areas = [
      ...new Set(enrichedWorkers.map((w) => w.assigned_area).filter(Boolean)),
    ].sort();

    const searchNeedle = normalizeText(search);
    const designationNeedle = normalizeText(designation);
    const availabilityNeedle = normalizeText(availability);
    const areaNeedle = normalizeText(area);

    const filteredWorkers = enrichedWorkers.filter((w) => {
      if (searchNeedle) {
        const matchesSearch =
          normalizeText(w.name).includes(searchNeedle) ||
          normalizeText(w.employee_id).includes(searchNeedle);
        if (!matchesSearch) return false;
      }
      if (designationNeedle && normalizeText(w.designation) !== designationNeedle) {
        return false;
      }
      if (
        availabilityNeedle &&
        normalizeText(w.availability_status) !== availabilityNeedle
      ) {
        return false;
      }
      if (areaNeedle && normalizeText(w.assigned_area) !== areaNeedle) {
        return false;
      }
      return true;
    });

    return {
      statistics,
      filters: { designations, areas },
      workers: filteredWorkers,
    };
  }

  async function updateWorkerAvailability(workerId, official, input) {
    const status = typeof input?.availability_status === 'string'
      ? input.availability_status.trim()
      : '';

    if (!ALLOWED_WORKER_AVAILABILITY.includes(status)) {
      throw new AppError(
        `Invalid availability status. Allowed values: ${ALLOWED_WORKER_AVAILABILITY.join(', ')}`,
        400,
        'VALIDATION_ERROR'
      );
    }

    const { data: worker, error: fetchError } = await db
      .from('department_workers')
      .select('*')
      .eq('id', workerId)
      .maybeSingle();

    if (fetchError) {
      throw new AppError('Failed to fetch worker record', 500, 'DATABASE_ERROR');
    }
    if (!worker) {
      throw new AppError('Worker not found', 404, 'WORKER_NOT_FOUND');
    }
    if (!matchesDepartmentAndArea(worker, official)) {
      throw new AppError(
        'You do not have permission to manage workers outside your department or area',
        403,
        'FORBIDDEN'
      );
    }

    const updatePayload = { availability_status: status };
    if (typeof input?.current_task === 'string') {
      updatePayload.current_task = input.current_task.trim() || null;
    }

    const { data: updated, error: updateError } = await db
      .from('department_workers')
      .update(updatePayload)
      .eq('id', workerId)
      .select('*')
      .single();

    if (updateError || !updated) {
      throw new AppError('Failed to update worker availability', 500, 'DATABASE_ERROR');
    }

    return { worker: updated };
  }

  return {
    listDepartmentWorkers,
    updateWorkerAvailability,
  };
}

export const defaultOfficialWorkersService = createOfficialWorkersService();
