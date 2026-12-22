import { supabase } from '../config/supabase.js';
import { AppError } from '../utils/errors.js';

/**
 * Factory for department CRUD service operations.
 */
export function createDepartmentService(db = supabase) {
  async function findDepartmentOrThrow(departmentId) {
    const { data: department, error } = await db
      .from('departments')
      .select('id, name, description, created_at')
      .eq('id', departmentId)
      .maybeSingle();

    if (error) {
      throw new AppError('Failed to fetch department', 500, 'DATABASE_ERROR');
    }
    if (!department) {
      throw new AppError('Department not found', 404, 'DEPARTMENT_NOT_FOUND');
    }
    return department;
  }

  async function listDepartments() {
    const { data, error } = await db
      .from('departments')
      .select('id, name, description, created_at')
      .order('name', { ascending: true });

    if (error) {
      throw new AppError('Failed to fetch departments', 500, 'DATABASE_ERROR');
    }
    return data || [];
  }

  async function getDepartmentById(departmentId) {
    return findDepartmentOrThrow(departmentId);
  }

  async function createDepartment(adminUser, { name, description }) {
    if (adminUser.role !== 'admin') {
      throw new AppError('Only admins can create departments', 403, 'FORBIDDEN');
    }

    const { data: existing, error: dupError } = await db
      .from('departments')
      .select('id')
      .ilike('name', name)
      .limit(1);

    if (dupError) {
      throw new AppError('Failed to check department uniqueness', 500, 'DATABASE_ERROR');
    }
    if (Array.isArray(existing) && existing.length > 0) {
      throw new AppError(
        `Department '${name}' already exists`,
        409,
        'DEPARTMENT_ALREADY_EXISTS'
      );
    }

    const { data: created, error: insertError } = await db
      .from('departments')
      .insert({ name, description })
      .select('id, name, description, created_at')
      .single();

    if (insertError || !created) {
      if (insertError?.code === '23505') {
        throw new AppError(
          `Department '${name}' already exists`,
          409,
          'DEPARTMENT_ALREADY_EXISTS'
        );
      }
      throw new AppError('Failed to create department', 500, 'DATABASE_ERROR');
    }

    return created;
  }

  async function updateDepartment(departmentId, adminUser, updates) {
    if (adminUser.role !== 'admin') {
      throw new AppError('Only admins can update departments', 403, 'FORBIDDEN');
    }

    await findDepartmentOrThrow(departmentId);

    if (updates.name) {
      const { data: existing, error: dupError } = await db
        .from('departments')
        .select('id')
        .ilike('name', updates.name)
        .neq('id', departmentId)
        .limit(1);

      if (dupError) {
        throw new AppError('Failed to check department uniqueness', 500, 'DATABASE_ERROR');
      }
      if (Array.isArray(existing) && existing.length > 0) {
        throw new AppError(
          `Department '${updates.name}' already exists`,
          409,
          'DEPARTMENT_ALREADY_EXISTS'
        );
      }
    }

    const { data: updated, error: updateError } = await db
      .from('departments')
      .update(updates)
      .eq('id', departmentId)
      .select('id, name, description, created_at')
      .single();

    if (updateError || !updated) {
      if (updateError?.code === '23505') {
        throw new AppError(
          `Department '${updates.name}' already exists`,
          409,
          'DEPARTMENT_ALREADY_EXISTS'
        );
      }
      throw new AppError('Failed to update department', 500, 'DATABASE_ERROR');
    }

    return updated;
  }

  async function deleteDepartment(departmentId, adminUser) {
    if (adminUser.role !== 'admin') {
      throw new AppError('Only admins can delete departments', 403, 'FORBIDDEN');
    }

    await findDepartmentOrThrow(departmentId);

    const { data: referencingComplaints, error: refError } = await db
      .from('complaints')
      .select('id')
      .eq('department_id', departmentId)
      .limit(1);

    if (refError) {
      throw new AppError(
        'Failed to verify department references',
        500,
        'DATABASE_ERROR'
      );
    }

    if (Array.isArray(referencingComplaints) && referencingComplaints.length > 0) {
      throw new AppError(
        'Cannot delete department because it is still referenced by existing complaints',
        409,
        'DEPARTMENT_IN_USE'
      );
    }

    const { error: deleteError } = await db
      .from('departments')
      .delete()
      .eq('id', departmentId);

    if (deleteError) {
      if (deleteError.code === '23503') {
        throw new AppError(
          'Cannot delete department because it is still referenced by existing complaints',
          409,
          'DEPARTMENT_IN_USE'
        );
      }
      throw new AppError('Failed to delete department', 500, 'DATABASE_ERROR');
    }

    return { id: departmentId };
  }

  return {
    listDepartments,
    getDepartmentById,
    createDepartment,
    updateDepartment,
    deleteDepartment,
  };
}

const defaultService = createDepartmentService();

export const listDepartments = defaultService.listDepartments;
export const getDepartmentById = defaultService.getDepartmentById;
export const createDepartment = defaultService.createDepartment;
export const updateDepartment = defaultService.updateDepartment;
export const deleteDepartment = defaultService.deleteDepartment;
