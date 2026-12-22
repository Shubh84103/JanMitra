import { supabase } from '../config/supabase.js';
import { AppError } from '../utils/errors.js';

/**
 * Baseline category-to-department mapping.
 * Kept modular so Python AI service recommendations can plug in during a later phase.
 */
export const CATEGORY_DEPARTMENT_MAP = {
  sanitation: 'Sanitation',
  'water supply': 'Water Supply',
  electricity: 'Electricity',
  'roads and infrastructure': 'Roads and Infrastructure',
  'public health': 'Public Health',
  'public safety': 'Public Safety',
};

/**
 * Factory for department routing and recommendation operations.
 */
export function createRoutingService(db = supabase) {
  /**
   * Recommends a department for a complaint category without assigning an officer.
   */
  async function recommendDepartmentForCategory(category) {
    if (typeof category !== 'string' || !category.trim()) {
      return {
        matched: false,
        category: null,
        recommended_department: null,
        reason: 'Category is empty or invalid',
      };
    }

    const normalized = category.trim().toLowerCase();
    const mappedDepartmentName = CATEGORY_DEPARTMENT_MAP[normalized];

    if (!mappedDepartmentName) {
      return {
        matched: false,
        category: category.trim(),
        recommended_department: null,
        reason: 'No matching department found for this category',
      };
    }

    const { data: department, error } = await db
      .from('departments')
      .select('id, name')
      .ilike('name', mappedDepartmentName)
      .maybeSingle();

    if (error) {
      throw new AppError('Failed to look up recommended department', 500, 'DATABASE_ERROR');
    }

    if (!department) {
      return {
        matched: false,
        category: category.trim(),
        recommended_department: null,
        reason: `Mapped department '${mappedDepartmentName}' was not found in database`,
      };
    }

    return {
      matched: true,
      category: category.trim(),
      recommended_department: {
        id: department.id,
        name: department.name,
      },
    };
  }

  /**
   * Routes a complaint to a specific department (admin only).
   * Preserves existing complaint category, priority, and status.
   */
  async function routeComplaintToDepartment(complaintId, adminUser, { department_id, remarks }) {
    if (adminUser.role !== 'admin') {
      throw new AppError('Only admins can route complaints to departments', 403, 'FORBIDDEN');
    }

    const { data: complaint, error: compError } = await db
      .from('complaints')
      .select('*')
      .eq('id', complaintId)
      .maybeSingle();

    if (compError) {
      throw new AppError('Failed to fetch complaint', 500, 'DATABASE_ERROR');
    }
    if (!complaint) {
      throw new AppError('Complaint not found', 404, 'COMPLAINT_NOT_FOUND');
    }

    const { data: department, error: deptError } = await db
      .from('departments')
      .select('id, name')
      .eq('id', department_id)
      .maybeSingle();

    if (deptError) {
      throw new AppError('Failed to verify department', 500, 'DATABASE_ERROR');
    }
    if (!department) {
      throw new AppError('Department not found', 404, 'DEPARTMENT_NOT_FOUND');
    }

    const { data: updatedComplaint, error: updateError } = await db
      .from('complaints')
      .update({
        department_id,
        updated_at: new Date().toISOString(),
      })
      .eq('id', complaintId)
      .select('*')
      .single();

    if (updateError || !updatedComplaint) {
      throw new AppError('Failed to route complaint to department', 500, 'DATABASE_ERROR');
    }

    const { error: historyError } = await db.from('status_history').insert({
      complaint_id: complaintId,
      changed_by: adminUser.id,
      old_status: complaint.status,
      new_status: complaint.status,
      remarks: remarks ?? `Routed to department: ${department.name}`,
    });

    if (historyError) {
      console.error('Failed to record department routing history:', historyError.message);
    }

    return {
      complaint: updatedComplaint,
      department,
    };
  }

  return {
    recommendDepartmentForCategory,
    routeComplaintToDepartment,
  };
}

const defaultService = createRoutingService();

export const recommendDepartmentForCategory = defaultService.recommendDepartmentForCategory;
export const routeComplaintToDepartment = defaultService.routeComplaintToDepartment;
