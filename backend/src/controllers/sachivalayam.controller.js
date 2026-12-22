import {
  findNearestSachivalayams,
  getSachivalayamDetails,
  getSachivalayamOfficers,
  listSachivalayams,
} from '../services/sachivalayam.service.js';
import { validateUuid } from '../utils/complaint.validators.js';
import {
  validateNearestQuery,
  validateSachivalayamSearchQuery,
} from '../utils/sachivalayam.validators.js';

export async function getNearestSachivalayam(req, res, next) {
  try {
    const query = validateNearestQuery(req.query);
    const result = await findNearestSachivalayams(query);
    res.status(200).json({ status: 'ok', data: result });
  } catch (err) {
    next(err);
  }
}

export async function getSachivalayams(req, res, next) {
  try {
    const query = validateSachivalayamSearchQuery(req.query);
    const result = await listSachivalayams(query);
    res.status(200).json({ status: 'ok', data: result });
  } catch (err) {
    next(err);
  }
}

export async function getSachivalayamById(req, res, next) {
  try {
    const id = validateUuid(req.params.id, 'sachivalayam id');
    const result = await getSachivalayamDetails(id);
    res.status(200).json({ status: 'ok', data: result });
  } catch (err) {
    next(err);
  }
}

export async function getOfficersForSachivalayam(req, res, next) {
  try {
    const id = validateUuid(req.params.id, 'sachivalayam id');
    const officers = await getSachivalayamOfficers(id);
    res.status(200).json({ status: 'ok', data: { officers } });
  } catch (err) {
    next(err);
  }
}
