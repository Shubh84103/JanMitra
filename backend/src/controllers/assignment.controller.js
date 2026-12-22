import {
  assignComplaint,
  getAssignmentById,
  listAssignments,
  listOfficers,
  reassignComplaint,
} from '../services/assignment.service.js';
import {
  validateAssignInput,
  validateAssignmentListQuery,
} from '../utils/assignment.validators.js';
import { validateUuid } from '../utils/complaint.validators.js';

export async function postAssignComplaint(req, res, next) {
  try {
    const complaintId = validateUuid(req.params.id, 'complaint id');
    const input = validateAssignInput(req.body);
    const result = await assignComplaint(complaintId, req.user, input);

    res.status(201).json({
      status: 'ok',
      message: 'Complaint assigned successfully',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function patchReassignComplaint(req, res, next) {
  try {
    const assignmentId = validateUuid(req.params.id, 'assignment id');
    const input = validateAssignInput(req.body);
    const result = await reassignComplaint(assignmentId, req.user, input);

    res.status(200).json({
      status: 'ok',
      message: 'Complaint reassigned successfully',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function getAssignments(req, res, next) {
  try {
    const query = validateAssignmentListQuery(req.query);
    const result = await listAssignments(req.user, query);

    res.status(200).json({
      status: 'ok',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function getAssignment(req, res, next) {
  try {
    const assignmentId = validateUuid(req.params.id, 'assignment id');
    const assignment = await getAssignmentById(assignmentId, req.user);

    res.status(200).json({
      status: 'ok',
      data: { assignment },
    });
  } catch (err) {
    next(err);
  }
}

export async function getOfficers(req, res, next) {
  try {
    const query = validateAssignmentListQuery(req.query);
    const result = await listOfficers(req.user, query);

    res.status(200).json({
      status: 'ok',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}
