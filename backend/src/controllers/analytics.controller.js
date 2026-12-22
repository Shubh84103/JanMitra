import {
  getCategoryDistribution,
  getComplaintTrends,
  getDepartmentAnalytics,
  getOverview,
  getPriorityDistribution,
  getResolutionTime,
  getStatusDistribution,
} from '../services/analytics.service.js';
import { validateTrendsQuery } from '../utils/analytics.validators.js';

export async function fetchOverview(_req, res, next) {
  try {
    const data = await getOverview();
    res.status(200).json({ status: 'ok', data });
  } catch (err) {
    next(err);
  }
}

export async function fetchStatusDistribution(_req, res, next) {
  try {
    const data = await getStatusDistribution();
    res.status(200).json({ status: 'ok', data });
  } catch (err) {
    next(err);
  }
}

export async function fetchCategoryDistribution(_req, res, next) {
  try {
    const data = await getCategoryDistribution();
    res.status(200).json({ status: 'ok', data });
  } catch (err) {
    next(err);
  }
}

export async function fetchPriorityDistribution(_req, res, next) {
  try {
    const data = await getPriorityDistribution();
    res.status(200).json({ status: 'ok', data });
  } catch (err) {
    next(err);
  }
}

export async function fetchDepartmentAnalytics(_req, res, next) {
  try {
    const data = await getDepartmentAnalytics();
    res.status(200).json({ status: 'ok', data });
  } catch (err) {
    next(err);
  }
}

export async function fetchComplaintTrends(req, res, next) {
  try {
    const query = validateTrendsQuery(req.query);
    const data = await getComplaintTrends(query);
    res.status(200).json({ status: 'ok', data });
  } catch (err) {
    next(err);
  }
}

export async function fetchResolutionTime(_req, res, next) {
  try {
    const data = await getResolutionTime();
    res.status(200).json({ status: 'ok', data });
  } catch (err) {
    next(err);
  }
}
