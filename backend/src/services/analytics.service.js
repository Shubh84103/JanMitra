import { supabase } from '../config/supabase.js';
import { COMPLAINT_STATUSES } from '../utils/complaint.validators.js';
import { AppError } from '../utils/errors.js';

export const COMPLAINT_PRIORITIES = ['low', 'medium', 'high', 'critical'];

const UNRESOLVED_STATUSES = ['submitted', 'classified', 'assigned', 'in_progress'];
const RESOLVED_STATUSES = ['resolved', 'closed'];

function getIsoWeekKey(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function formatTrendBucket(isoString, period) {
  const date = new Date(isoString);
  if (period === 'daily') {
    return date.toISOString().slice(0, 10);
  }
  if (period === 'weekly') {
    return getIsoWeekKey(date);
  }
  return date.toISOString().slice(0, 7);
}

/**
 * Factory for admin analytics service.
 */
export function createAnalyticsService(db = supabase) {
  async function countComplaintsByField(field, value) {
    let query = db.from('complaints').select('id', { count: 'exact', head: true });
    if (field && value !== undefined) {
      query = query.eq(field, value);
    }

    const { count, error } = await query;
    if (error) {
      throw new AppError('Failed to compute complaint counts', 500, 'DATABASE_ERROR');
    }
    return count ?? 0;
  }

  async function getOverview() {
    const [total, ...statusCounts] = await Promise.all([
      countComplaintsByField(),
      ...COMPLAINT_STATUSES.map((s) => countComplaintsByField('status', s)),
    ]);

    const byStatus = {};
    COMPLAINT_STATUSES.forEach((s, idx) => {
      byStatus[s] = statusCounts[idx];
    });

    const unresolved = UNRESOLVED_STATUSES.reduce((acc, s) => acc + (byStatus[s] || 0), 0);

    return {
      total_complaints: total,
      submitted: byStatus.submitted,
      classified: byStatus.classified,
      assigned: byStatus.assigned,
      in_progress: byStatus.in_progress,
      resolved: byStatus.resolved,
      closed: byStatus.closed,
      rejected: byStatus.rejected,
      unresolved,
    };
  }

  async function getStatusDistribution() {
    const overview = await getOverview();
    const total = overview.total_complaints;

    const distribution = COMPLAINT_STATUSES.map((status) => {
      const count = overview[status];
      return {
        status,
        count,
        percentage: total === 0 ? 0 : Number(((count / total) * 100).toFixed(2)),
      };
    });

    return {
      total_complaints: total,
      distribution,
    };
  }

  async function getCategoryDistribution() {
    const { data, error } = await db.from('complaints').select('category');
    if (error) {
      throw new AppError('Failed to fetch category statistics', 500, 'DATABASE_ERROR');
    }

    const rows = data || [];
    const total = rows.length;
    const countsMap = new Map();

    for (const row of rows) {
      const label =
        typeof row.category === 'string' && row.category.trim()
          ? row.category.trim()
          : 'unclassified';
      countsMap.set(label, (countsMap.get(label) || 0) + 1);
    }

    const categories = [...countsMap.entries()]
      .map(([category, count]) => ({
        category,
        count,
        percentage: total === 0 ? 0 : Number(((count / total) * 100).toFixed(2)),
      }))
      .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));

    return {
      total_complaints: total,
      categories,
    };
  }

  async function getPriorityDistribution() {
    const counts = await Promise.all(
      COMPLAINT_PRIORITIES.map((p) => countComplaintsByField('priority', p))
    );

    const total = counts.reduce((sum, c) => sum + c, 0);
    const priorities = {};
    COMPLAINT_PRIORITIES.forEach((p, idx) => {
      priorities[p] = counts[idx];
    });

    return {
      total_complaints: total,
      ...priorities,
    };
  }

  async function getDepartmentAnalytics() {
    const [deptRes, compRes] = await Promise.all([
      db.from('departments').select('id, name').order('name', { ascending: true }),
      db.from('complaints').select('department_id, status'),
    ]);

    if (deptRes.error) {
      throw new AppError('Failed to fetch departments', 500, 'DATABASE_ERROR');
    }
    if (compRes.error) {
      throw new AppError('Failed to fetch complaint department data', 500, 'DATABASE_ERROR');
    }

    const statsByDept = new Map();
    for (const dept of deptRes.data || []) {
      statsByDept.set(dept.id, {
        department_id: dept.id,
        department_name: dept.name,
        total_complaints: 0,
        resolved_complaints: 0,
        pending_complaints: 0,
        resolution_rate: 0,
      });
    }

    // Aggregate directly from complaints.department_id to avoid double counting
    for (const c of compRes.data || []) {
      if (!c.department_id || !statsByDept.has(c.department_id)) continue;
      const entry = statsByDept.get(c.department_id);
      entry.total_complaints += 1;
      if (RESOLVED_STATUSES.includes(c.status)) {
        entry.resolved_complaints += 1;
      } else if (UNRESOLVED_STATUSES.includes(c.status)) {
        entry.pending_complaints += 1;
      }
    }

    const departments = [...statsByDept.values()].map((entry) => ({
      ...entry,
      resolution_rate:
        entry.total_complaints === 0
          ? 0
          : Number(((entry.resolved_complaints / entry.total_complaints) * 100).toFixed(2)),
    }));

    return { departments };
  }

  async function getComplaintTrends({ period, from, to }) {
    const { data, error } = await db
      .from('complaints')
      .select('created_at')
      .gte('created_at', from)
      .lte('created_at', to)
      .order('created_at', { ascending: true });

    if (error) {
      throw new AppError('Failed to fetch complaint trends', 500, 'DATABASE_ERROR');
    }

    const buckets = new Map();
    for (const row of data || []) {
      const key = formatTrendBucket(row.created_at, period);
      buckets.set(key, (buckets.get(key) || 0) + 1);
    }

    const series = [...buckets.entries()].map(([bucket, count]) => ({
      bucket,
      count,
    }));

    return {
      period,
      from,
      to,
      total: (data || []).length,
      series,
    };
  }

  async function getResolutionTime() {
    const { data: resolvedComplaints, error: compError } = await db
      .from('complaints')
      .select('id, created_at')
      .in('status', RESOLVED_STATUSES);

    if (compError) {
      throw new AppError('Failed to fetch resolved complaints', 500, 'DATABASE_ERROR');
    }

    if (!resolvedComplaints || resolvedComplaints.length === 0) {
      return {
        average_resolution_hours: 0,
        average_resolution_seconds: 0,
        total_resolved_complaints: 0,
        unit: 'hours',
        calculation_basis: 'first_resolved_transition',
      };
    }

    const complaintMap = new Map(
      resolvedComplaints.map((c) => [c.id, new Date(c.created_at).getTime()])
    );
    const complaintIds = [...complaintMap.keys()];

    const { data: historyRows, error: histError } = await db
      .from('status_history')
      .select('complaint_id, created_at')
      .in('complaint_id', complaintIds)
      .eq('new_status', 'resolved')
      .order('created_at', { ascending: true });

    if (histError) {
      throw new AppError('Failed to fetch resolution history', 500, 'DATABASE_ERROR');
    }

    const firstResolvedMs = new Map();
    for (const row of historyRows || []) {
      if (!firstResolvedMs.has(row.complaint_id)) {
        firstResolvedMs.set(row.complaint_id, new Date(row.created_at).getTime());
      }
    }

    let totalSeconds = 0;
    let counted = 0;
    for (const [complaintId, resolvedAtMs] of firstResolvedMs.entries()) {
      const createdAtMs = complaintMap.get(complaintId);
      if (Number.isFinite(createdAtMs) && Number.isFinite(resolvedAtMs)) {
        totalSeconds += Math.max(0, (resolvedAtMs - createdAtMs) / 1000);
        counted += 1;
      }
    }

    if (counted === 0) {
      return {
        average_resolution_hours: 0,
        average_resolution_seconds: 0,
        total_resolved_complaints: 0,
        unit: 'hours',
        calculation_basis: 'first_resolved_transition',
      };
    }

    const avgSeconds = totalSeconds / counted;
    return {
      average_resolution_hours: Number((avgSeconds / 3600).toFixed(2)),
      average_resolution_seconds: Number(avgSeconds.toFixed(2)),
      total_resolved_complaints: counted,
      unit: 'hours',
      calculation_basis: 'first_resolved_transition',
    };
  }

  return {
    getOverview,
    getStatusDistribution,
    getCategoryDistribution,
    getPriorityDistribution,
    getDepartmentAnalytics,
    getComplaintTrends,
    getResolutionTime,
  };
}

const defaultService = createAnalyticsService();

export const getOverview = defaultService.getOverview;
export const getStatusDistribution = defaultService.getStatusDistribution;
export const getCategoryDistribution = defaultService.getCategoryDistribution;
export const getPriorityDistribution = defaultService.getPriorityDistribution;
export const getDepartmentAnalytics = defaultService.getDepartmentAnalytics;
export const getComplaintTrends = defaultService.getComplaintTrends;
export const getResolutionTime = defaultService.getResolutionTime;
