import {
  createDepartment,
  deleteDepartment,
  getDepartmentById,
  listDepartments,
  updateDepartment,
} from '../services/department.service.js';
import {
  recommendDepartmentForCategory,
  routeComplaintToDepartment,
} from '../services/routing.service.js';
import { validateUuid } from '../utils/complaint.validators.js';
import {
  validateCreateDepartmentInput,
  validateRouteDepartmentInput,
  validateUpdateDepartmentInput,
} from '../utils/department.validators.js';

export async function getDepartments(_req, res, next) {
  try {
    const departments = await listDepartments();
    res.status(200).json({
      status: 'ok',
      data: { departments },
    });
  } catch (err) {
    next(err);
  }
}

export async function getDepartment(req, res, next) {
  try {
    const departmentId = validateUuid(req.params.id, 'department id');
    const department = await getDepartmentById(departmentId);
    res.status(200).json({
      status: 'ok',
      data: { department },
    });
  } catch (err) {
    next(err);
  }
}

export async function postDepartment(req, res, next) {
  try {
    const input = validateCreateDepartmentInput(req.body);
    const department = await createDepartment(req.user, input);
    res.status(201).json({
      status: 'ok',
      message: 'Department created successfully',
      data: { department },
    });
  } catch (err) {
    next(err);
  }
}

export async function patchDepartment(req, res, next) {
  try {
    const departmentId = validateUuid(req.params.id, 'department id');
    const updates = validateUpdateDepartmentInput(req.body);
    const department = await updateDepartment(departmentId, req.user, updates);
    res.status(200).json({
      status: 'ok',
      message: 'Department updated successfully',
      data: { department },
    });
  } catch (err) {
    next(err);
  }
}

export async function removeDepartment(req, res, next) {
  try {
    const departmentId = validateUuid(req.params.id, 'department id');
    await deleteDepartment(departmentId, req.user);
    res.status(200).json({
      status: 'ok',
      message: 'Department deleted successfully',
    });
  } catch (err) {
    next(err);
  }
}

export async function getRecommendedDepartment(req, res, next) {
  try {
    const recommendation = await recommendDepartmentForCategory(req.query.category);
    res.status(200).json({
      status: 'ok',
      data: recommendation,
    });
  } catch (err) {
    next(err);
  }
}

export async function patchComplaintDepartment(req, res, next) {
  try {
    const complaintId = validateUuid(req.params.id, 'complaint id');
    const input = validateRouteDepartmentInput(req.body);
    const result = await routeComplaintToDepartment(complaintId, req.user, input);

    res.status(200).json({
      status: 'ok',
      message: 'Complaint routed to department successfully',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}
