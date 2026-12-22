import { supabase } from '../config/supabase.js';
import { isValidStatusTransition } from '../utils/complaint.validators.js';
import { AppError } from '../utils/errors.js';
import { attachTrackingId } from './complaint.service.js';
import { defaultOfficialWorkersService } from './officialWorkers.service.js';

function normalizeDepartmentName(value) {
  return String(value || '')
    .trim()
    .toLowerCase();
}

function matchesOfficialDepartment(complaint, officialDepartment, deptNameById) {
  const targetDept = normalizeDepartmentName(officialDepartment);
  if (!targetDept) return true;

  const complaintDeptName = normalizeDepartmentName(
    deptNameById.get(complaint.department_id)
  );
  const complaintCategory = normalizeDepartmentName(complaint.category);

  return (
    complaintDeptName === targetDept ||
    complaintCategory === targetDept ||
    (complaintDeptName && complaintDeptName.includes(targetDept)) ||
    (complaintCategory && complaintCategory.includes(targetDept))
  );
}

export function createOfficialDashboardService(db = supabase) {
  async function fetchDepartmentsMap() {
    const { data, error } = await db.from('departments').select('id, name');
    if (error) {
      throw new AppError('Failed to fetch departments', 500, 'DATABASE_ERROR');
    }
    const map = new Map();
    for (const row of data || []) {
      map.set(row.id, row.name);
    }
    return map;
  }

  async function fetchResolutionsMap(complaintIds) {
    const map = new Map();
    if (!complaintIds || complaintIds.length === 0) return map;

    const { data, error } = await db
      .from('complaint_resolutions')
      .select('*')
      .in('complaint_id', complaintIds);

    if (!error && Array.isArray(data)) {
      for (const row of data) {
        map.set(row.complaint_id, row);
      }
    }
    return map;
  }

  async function fetchCitizenNamesMap(citizenIds) {
    const map = new Map();
    const uniqueIds = [...new Set((citizenIds || []).filter(Boolean))];
    if (uniqueIds.length === 0) return map;

    const { data, error } = await db
      .from('profiles')
      .select('id, full_name')
      .in('id', uniqueIds);

    if (!error && Array.isArray(data)) {
      for (const row of data) {
        map.set(row.id, row.full_name);
      }
    }
    return map;
  }

  function computeDepartmentStatistics(allComplaints) {
    const raw = {
      submitted: 0,
      classified: 0,
      assigned: 0,
      in_progress: 0,
      resolved: 0,
      closed: 0,
      rejected: 0,
    };

    for (const c of allComplaints) {
      if (raw[c.status] !== undefined) {
        raw[c.status] += 1;
      }
    }

    const total = allComplaints.length;
    const submitted = raw.submitted + raw.classified;
    const assigned = raw.assigned;
    const in_progress = raw.in_progress;
    const resolved = raw.resolved + raw.closed;
    const pending = submitted + assigned + in_progress;
    const resolution_rate = total > 0 ? Math.round((resolved / total) * 100) : 0;

    return {
      total,
      submitted,
      assigned,
      in_progress,
      resolved,
      rejected: raw.rejected,
      pending,
      resolution_rate,
    };
  }

  async function fetchDepartmentComplaints(official, { status } = {}) {
    const deptMap = await fetchDepartmentsMap();

    const { data: rows, error } = await db
      .from('complaints')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      throw new AppError('Failed to fetch department complaints', 500, 'DATABASE_ERROR');
    }

    const departmentAll = (rows || []).filter((c) =>
      matchesOfficialDepartment(c, official.department, deptMap)
    );

    const filtered = status
      ? departmentAll.filter((c) => {
          if (status === 'submitted') {
            return c.status === 'submitted' || c.status === 'classified';
          }
          if (status === 'resolved') {
            return c.status === 'resolved' || c.status === 'closed';
          }
          return c.status === status;
        })
      : departmentAll;

    const [resolutionsMap, citizenNamesMap] = await Promise.all([
      fetchResolutionsMap(filtered.map((c) => c.id)),
      fetchCitizenNamesMap(filtered.map((c) => c.citizen_id)),
    ]);

    return filtered.map((complaint) => {
      const enriched = attachTrackingId(complaint);
      return {
        ...enriched,
        citizen_name: citizenNamesMap.get(complaint.citizen_id) || 'Citizen',
        department_name:
          deptMap.get(complaint.department_id) || complaint.category || official.department,
        resolution: resolutionsMap.get(complaint.id) || null,
      };
    });
  }

  async function fetchDepartmentDashboardData(official, { status } = {}) {
    const allDepartmentComplaints = await fetchDepartmentComplaints(official);
    const statistics = computeDepartmentStatistics(allDepartmentComplaints);

    const complaints = status
      ? allDepartmentComplaints.filter((c) => {
          if (status === 'submitted') {
            return c.status === 'submitted' || c.status === 'classified';
          }
          if (status === 'resolved') {
            return c.status === 'resolved' || c.status === 'closed';
          }
          return c.status === status;
        })
      : allDepartmentComplaints;

    return {
      statistics,
      complaints,
    };
  }

  async function updateComplaintProgress(complaintId, official, input) {
    const deptMap = await fetchDepartmentsMap();

    const { data: complaint, error: fetchError } = await db
      .from('complaints')
      .select('*')
      .eq('id', complaintId)
      .maybeSingle();

    if (fetchError) {
      throw new AppError('Failed to fetch complaint', 500, 'DATABASE_ERROR');
    }
    if (!complaint) {
      throw new AppError('Complaint not found', 404, 'COMPLAINT_NOT_FOUND');
    }

    if (!matchesOfficialDepartment(complaint, official.department, deptMap)) {
      throw new AppError(
        'You do not have permission to update complaints outside your department',
        403,
        'FORBIDDEN'
      );
    }

    if (!isValidStatusTransition(complaint.status, input.status)) {
      throw new AppError(
        `Invalid status transition from '${complaint.status}' to '${input.status}'`,
        400,
        'INVALID_STATUS_TRANSITION'
      );
    }

    const resolutionDescription =
      typeof input.resolution_description === 'string'
        ? input.resolution_description.trim()
        : '';

    if (input.status === 'resolved' && !resolutionDescription) {
      throw new AppError(
        'Resolution description is required when marking a complaint as resolved',
        400,
        'VALIDATION_ERROR'
      );
    }

    const { data: updated, error: updateError } = await db
      .from('complaints')
      .update({
        status: input.status,
        updated_at: new Date().toISOString(),
      })
      .eq('id', complaintId)
      .select('*')
      .single();

    if (updateError || !updated) {
      throw new AppError('Failed to update complaint status', 500, 'DATABASE_ERROR');
    }

    await db.from('status_history').insert({
      complaint_id: complaintId,
      changed_by: null,
      old_status: complaint.status,
      new_status: input.status,
      remarks:
        input.remarks?.trim() ||
        `Updated to ${input.status} by ${official.name} (${official.uid})`,
    });

    let resolution = null;
    if (input.status === 'resolved') {
      const actionTaken =
        typeof input.action_taken === 'string' ? input.action_taken.trim() : null;
      const afterPhotoUrl =
        typeof input.after_photo_url === 'string' && input.after_photo_url.trim()
          ? input.after_photo_url.trim()
          : null;

      const { data: savedResolution, error: resError } = await db
        .from('complaint_resolutions')
        .upsert(
          {
            complaint_id: complaintId,
            resolved_by: null,
            department_id: complaint.department_id || null,
            department_name:
              deptMap.get(complaint.department_id) ||
              complaint.category ||
              official.department,
            action_taken: actionTaken || `Resolved by ${official.name} (${official.uid})`,
            resolution_description: resolutionDescription,
            after_photo_url: afterPhotoUrl,
            verification_status: 'verified',
            resolved_at: new Date().toISOString(),
          },
          { onConflict: 'complaint_id' }
        )
        .select('*')
        .single();

      if (resError) {
        throw new AppError('Failed to save resolution details', 500, 'DATABASE_ERROR');
      }
      resolution = savedResolution;
    }

    return {
      complaint: {
        ...attachTrackingId(updated),
        department_name:
          deptMap.get(updated.department_id) || updated.category || official.department,
        resolution,
      },
    };
  }

  function buildTrendsSeries(complaints, { range = '30d', from, to } = {}) {
    const now = new Date();
    let endDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    let startDate;

    if (range === 'custom' && from && to) {
      const parsedFrom = new Date(`${from}T00:00:00Z`);
      const parsedTo = new Date(`${to}T00:00:00Z`);
      if (!Number.isNaN(parsedFrom.getTime()) && !Number.isNaN(parsedTo.getTime()) && parsedFrom <= parsedTo) {
        startDate = parsedFrom;
        endDate = parsedTo;
      }
    }

    if (!startDate) {
      const days = range === '7d' ? 6 : range === '90d' ? 89 : 29;
      startDate = new Date(endDate);
      startDate.setUTCDate(startDate.getUTCDate() - days);
    }

    const diffDays = Math.max(
      1,
      Math.round((endDate.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000)) + 1
    );
    const bucketMode = diffDays > 45 ? 'week' : 'day';

    const getBucketKey = (dateObj) => {
      if (bucketMode === 'day') {
        return dateObj.toISOString().slice(0, 10);
      }
      const d = new Date(Date.UTC(dateObj.getUTCFullYear(), dateObj.getUTCMonth(), dateObj.getUTCDate()));
      const day = d.getUTCDay();
      d.setUTCDate(d.getUTCDate() - day);
      return d.toISOString().slice(0, 10);
    };

    const buckets = new Map();
    const cursor = new Date(startDate);
    while (cursor <= endDate) {
      const key = getBucketKey(cursor);
      if (!buckets.has(key)) {
        buckets.set(key, {
          date: key,
          label: key.slice(5),
          received: 0,
          resolved: 0,
        });
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    for (const c of complaints) {
      if (c.created_at) {
        const created = new Date(c.created_at);
        if (!Number.isNaN(created.getTime())) {
          const key = getBucketKey(created);
          if (buckets.has(key)) {
            buckets.get(key).received += 1;
          }
        }
      }
      if (c.status === 'resolved' || c.status === 'closed') {
        const resolvedAtStr = c.resolution?.resolved_at || c.updated_at || c.created_at;
        if (resolvedAtStr) {
          const resolvedAt = new Date(resolvedAtStr);
          if (!Number.isNaN(resolvedAt.getTime())) {
            const key = getBucketKey(resolvedAt);
            if (buckets.has(key)) {
              buckets.get(key).resolved += 1;
            }
          }
        }
      }
    }

    return [...buckets.values()];
  }

  async function getHodDashboardSummary(hod, trendParams = {}) {
    const [deptMap, allComplaintsRes, departmentsListRes, assignmentsRes] =
      await Promise.all([
        fetchDepartmentsMap(),
        db.from('complaints').select('*').order('created_at', { ascending: false }),
        db.from('departments').select('id, name').order('name', { ascending: true }),
        db.from('assignments').select('complaint_id, officer_id, assigned_at'),
      ]);

    if (allComplaintsRes.error) {
      throw new AppError('Failed to fetch complaints', 500, 'DATABASE_ERROR');
    }

    const allComplaintsRows = allComplaintsRes.data || [];
    const departmentRows = allComplaintsRows.filter((c) =>
      matchesOfficialDepartment(c, hod.department, deptMap)
    );

    const [resolutionsMap, citizenNamesMap] = await Promise.all([
      fetchResolutionsMap(departmentRows.map((c) => c.id)),
      fetchCitizenNamesMap(departmentRows.map((c) => c.citizen_id)),
    ]);

    const assignmentRows = assignmentsRes.data || [];
    const officerIds = [...new Set(assignmentRows.map((a) => a.officer_id).filter(Boolean))];
    const officerNamesMap = await fetchCitizenNamesMap(officerIds);

    const assignedOfficerByComplaint = new Map();
    for (const a of assignmentRows) {
      if (!assignedOfficerByComplaint.has(a.complaint_id)) {
        assignedOfficerByComplaint.set(a.complaint_id, {
          officer_id: a.officer_id,
          officer_name: officerNamesMap.get(a.officer_id) || 'Assigned Officer',
        });
      }
    }

    const complaints = departmentRows.map((complaint) => {
      const enriched = attachTrackingId(complaint);
      const assignedInfo = assignedOfficerByComplaint.get(complaint.id);
      return {
        ...enriched,
        citizen_name: citizenNamesMap.get(complaint.citizen_id) || 'Citizen',
        assigned_official: assignedInfo?.officer_name || 'Unassigned',
        department_name:
          deptMap.get(complaint.department_id) || complaint.category || hod.department,
        resolution: resolutionsMap.get(complaint.id) || null,
      };
    });

    const stats = computeDepartmentStatistics(complaints);

    // Average resolution time in hours from actual resolved_at / updated_at - created_at
    const resolutionDurationsHours = [];
    for (const c of complaints) {
      if (c.status === 'resolved' || c.status === 'closed') {
        const endStr = c.resolution?.resolved_at || c.updated_at;
        if (c.created_at && endStr) {
          const ms = new Date(endStr).getTime() - new Date(c.created_at).getTime();
          if (Number.isFinite(ms) && ms >= 0) {
            resolutionDurationsHours.push(ms / (1000 * 60 * 60));
          }
        }
      }
    }
    const avgResolutionHours =
      resolutionDurationsHours.length > 0
        ? Math.round(
            (resolutionDurationsHours.reduce((sum, h) => sum + h, 0) /
              resolutionDurationsHours.length) *
              10
          ) / 10
        : null;

    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const overdueCount = complaints.filter(
      (c) =>
        !['resolved', 'closed', 'rejected'].includes(c.status) &&
        c.created_at &&
        new Date(c.created_at).getTime() < sevenDaysAgo
    ).length;

    const escalatedComplaints = complaints.filter(
      (c) =>
        ['high', 'critical'].includes(String(c.priority || '').toLowerCase()) &&
        !['resolved', 'closed', 'rejected'].includes(c.status)
    );

    // Department-wise comparison across all departments in DB
    const deptComparisonMap = new Map();
    for (const d of departmentsListRes.data || []) {
      deptComparisonMap.set(d.name, {
        department: d.name,
        total: 0,
        resolved: 0,
        pending: 0,
      });
    }
    for (const c of allComplaintsRows) {
      const deptName = deptMap.get(c.department_id) || c.category || 'Unassigned';
      if (!deptComparisonMap.has(deptName)) {
        deptComparisonMap.set(deptName, {
          department: deptName,
          total: 0,
          resolved: 0,
          pending: 0,
        });
      }
      const bucket = deptComparisonMap.get(deptName);
      bucket.total += 1;
      if (c.status === 'resolved' || c.status === 'closed') {
        bucket.resolved += 1;
      } else if (c.status !== 'rejected') {
        bucket.pending += 1;
      }
    }
    const department_comparison = [...deptComparisonMap.values()].sort(
      (a, b) => b.total - a.total
    );

    // Category-wise breakdown across all complaints (or department)
    const categoryCounts = new Map();
    for (const c of allComplaintsRows) {
      const cat = c.category || deptMap.get(c.department_id) || 'Unclassified';
      categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
    }
    const allTotal = allComplaintsRows.length;
    const category_breakdown = [...categoryCounts.entries()]
      .map(([category, count]) => ({
        category,
        count,
        percentage: allTotal > 0 ? Math.round((count / allTotal) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    const trends = buildTrendsSeries(complaints, trendParams);

    const { data: officials, error: offError } = await db
      .from('official_accounts')
      .select('id, uid, name, role, department, designation, assigned_area, is_active, created_at')
      .eq('role', 'OFFICIAL')
      .eq('department', hod.department)
      .order('name', { ascending: true });

    if (offError) {
      throw new AppError('Failed to fetch department officials', 500, 'DATABASE_ERROR');
    }

    // Official performance based on actual assignments in DB
    const complaintStatusById = new Map(allComplaintsRows.map((c) => [c.id, c.status]));
    const officialPerfMap = new Map();
    for (const a of assignmentRows) {
      const name = officerNamesMap.get(a.officer_id);
      if (!name) continue;
      if (!officialPerfMap.has(a.officer_id)) {
        officialPerfMap.set(a.officer_id, {
          id: a.officer_id,
          name,
          assigned: 0,
          resolved: 0,
          pending: 0,
        });
      }
      const p = officialPerfMap.get(a.officer_id);
      p.assigned += 1;
      const st = complaintStatusById.get(a.complaint_id);
      if (st === 'resolved' || st === 'closed') {
        p.resolved += 1;
      } else if (st && st !== 'rejected') {
        p.pending += 1;
      }
    }

    const official_performance = (officials || []).map((off) => {
      const matched = [...officialPerfMap.values()].find(
        (p) => normalizeDepartmentName(p.name) === normalizeDepartmentName(off.name)
      );
      return {
        id: off.id,
        uid: off.uid,
        name: off.name,
        designation: off.designation,
        assigned_area: off.assigned_area,
        is_active: off.is_active,
        assigned: matched?.assigned || 0,
        resolved: matched?.resolved || 0,
        pending: matched?.pending || 0,
      };
    });

    let workersSummary = {
      statistics: {
        total_workers: 0,
        available_workers: 0,
        assigned_workers: 0,
        on_duty_workers: 0,
        on_leave_workers: 0,
        inactive_workers: 0,
      },
      workers: [],
    };
    try {
      workersSummary = await defaultOfficialWorkersService.listDepartmentWorkers(hod);
    } catch {
      // Keep HOD dashboard functional if workers table is not yet populated
    }

    return {
      department: hod.department,
      statistics: {
        ...stats,
        avg_resolution_hours: avgResolutionHours,
        overdue_count: overdueCount,
        escalated_count: escalatedComplaints.length,
        active_officials: (officials || []).filter((o) => o.is_active).length,
        total_workers: workersSummary.statistics.total_workers,
        available_workers: workersSummary.statistics.available_workers,
      },
      department_comparison,
      category_breakdown,
      trends,
      official_performance,
      escalated_complaints: escalatedComplaints,
      officials: officials || [],
      workers: workersSummary.workers || [],
      worker_statistics: workersSummary.statistics,
      complaints,
    };
  }

  const CITY_CATEGORIES = [
    'Roads and Infrastructure',
    'Water Supply',
    'Electricity',
    'Sanitation and Waste Management',
    'Healthcare',
    'Education',
    'Social Welfare',
    'Drainage',
    'Public Safety',
  ];

  function filterByDateRange(rows, { range = 'all', from = '', to = '' } = {}) {
    if (!range || range === 'all') return rows;
    const now = new Date();
    let startMs = null;
    let endMs = null;

    if (range === 'custom' && from && to) {
      const f = new Date(`${from}T00:00:00Z`).getTime();
      const t = new Date(`${to}T23:59:59Z`).getTime();
      if (!Number.isNaN(f) && !Number.isNaN(t) && f <= t) {
        startMs = f;
        endMs = t;
      }
    } else {
      const days = range === '7d' ? 7 : range === '90d' ? 90 : 30;
      startMs = now.getTime() - days * 24 * 60 * 60 * 1000;
      endMs = now.getTime();
    }

    if (startMs == null || endMs == null) return rows;

    return rows.filter((c) => {
      if (!c.created_at) return false;
      const ts = new Date(c.created_at).getTime();
      return !Number.isNaN(ts) && ts >= startMs && ts <= endMs;
    });
  }

  async function getHodCategoryAnalytics(hod, { range = 'all', from = '', to = '' } = {}) {
    const [deptMap, allComplaintsRes, assignmentsRes] = await Promise.all([
      fetchDepartmentsMap(),
      db.from('complaints').select('*').order('created_at', { ascending: false }),
      db.from('assignments').select('complaint_id, officer_id, assigned_at'),
    ]);

    if (allComplaintsRes.error) {
      throw new AppError('Failed to fetch city complaints', 500, 'DATABASE_ERROR');
    }

    const filteredRows = filterByDateRange(allComplaintsRes.data || [], { range, from, to });

    const [resolutionsMap, citizenNamesMap] = await Promise.all([
      fetchResolutionsMap(filteredRows.map((c) => c.id)),
      fetchCitizenNamesMap(filteredRows.map((c) => c.citizen_id)),
    ]);

    const assignmentRows = assignmentsRes.data || [];
    const officerIds = [...new Set(assignmentRows.map((a) => a.officer_id).filter(Boolean))];
    const officerNamesMap = await fetchCitizenNamesMap(officerIds);
    const assignedByComplaint = new Map();
    for (const a of assignmentRows) {
      if (!assignedByComplaint.has(a.complaint_id)) {
        assignedByComplaint.set(a.complaint_id, officerNamesMap.get(a.officer_id) || 'Assigned Officer');
      }
    }

    const buckets = new Map();
    for (const cat of CITY_CATEGORIES) {
      buckets.set(cat, {
        category: cat,
        total: 0,
        resolved: 0,
        pending: 0,
        percentage: 0,
        complaints: [],
      });
    }

    for (const c of filteredRows) {
      const cat = c.category || deptMap.get(c.department_id) || 'Other';
      if (!buckets.has(cat)) {
        buckets.set(cat, {
          category: cat,
          total: 0,
          resolved: 0,
          pending: 0,
          percentage: 0,
          complaints: [],
        });
      }
      const bucket = buckets.get(cat);
      bucket.total += 1;
      if (c.status === 'resolved' || c.status === 'closed') {
        bucket.resolved += 1;
      } else if (c.status !== 'rejected') {
        bucket.pending += 1;
      }

      bucket.complaints.push({
        ...attachTrackingId(c),
        citizen_name: citizenNamesMap.get(c.citizen_id) || 'Citizen',
        assigned_official: assignedByComplaint.get(c.id) || 'Unassigned',
        department_name: deptMap.get(c.department_id) || cat || hod.department,
        resolution: resolutionsMap.get(c.id) || null,
      });
    }

    const grandTotal = filteredRows.length;
    const categories = [...buckets.values()]
      .map((b) => ({
        ...b,
        percentage: grandTotal > 0 ? Math.round((b.total / grandTotal) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));

    return {
      total: grandTotal,
      range,
      categories,
    };
  }

  async function getHodOfficialDetail(hod, officialId) {
    const { data: targetOfficial, error: offErr } = await db
      .from('official_accounts')
      .select('id, uid, name, role, department, designation, assigned_area, is_active, created_at')
      .eq('id', officialId)
      .eq('role', 'OFFICIAL')
      .maybeSingle();

    if (offErr) {
      throw new AppError('Failed to fetch official profile', 500, 'DATABASE_ERROR');
    }
    if (!targetOfficial) {
      throw new AppError('Official not found', 404, 'OFFICIAL_NOT_FOUND');
    }
    if (normalizeDepartmentName(targetOfficial.department) !== normalizeDepartmentName(hod.department)) {
      throw new AppError(
        'You do not have permission to view officials outside your department',
        403,
        'FORBIDDEN'
      );
    }

    const [deptMap, assignmentsRes, allComplaintsRes] = await Promise.all([
      fetchDepartmentsMap(),
      db.from('assignments').select('complaint_id, officer_id, assigned_at'),
      db.from('complaints').select('*').order('created_at', { ascending: false }),
    ]);

    const assignmentRows = assignmentsRes.data || [];
    const officerIds = [...new Set(assignmentRows.map((a) => a.officer_id).filter(Boolean))];
    const officerNamesMap = await fetchCitizenNamesMap(officerIds);

    const matchingAssignments = assignmentRows.filter((a) => {
      if (a.officer_id === targetOfficial.id) return true;
      const officerName = officerNamesMap.get(a.officer_id);
      return (
        officerName &&
        normalizeDepartmentName(officerName) === normalizeDepartmentName(targetOfficial.name)
      );
    });

    const assignmentByComplaint = new Map();
    for (const a of matchingAssignments) {
      if (!assignmentByComplaint.has(a.complaint_id)) {
        assignmentByComplaint.set(a.complaint_id, a.assigned_at);
      }
    }

    const assignedComplaintsRaw = (allComplaintsRes.data || []).filter((c) =>
      assignmentByComplaint.has(c.id)
    );

    const [resolutionsMap, citizenNamesMap] = await Promise.all([
      fetchResolutionsMap(assignedComplaintsRaw.map((c) => c.id)),
      fetchCitizenNamesMap(assignedComplaintsRaw.map((c) => c.citizen_id)),
    ]);

    const complaints = assignedComplaintsRaw.map((c) => {
      const resolution = resolutionsMap.get(c.id) || null;
      return {
        ...attachTrackingId(c),
        citizen_name: citizenNamesMap.get(c.citizen_id) || 'Citizen',
        department_name: deptMap.get(c.department_id) || c.category || targetOfficial.department,
        assigned_at: assignmentByComplaint.get(c.id) || null,
        resolved_at: resolution?.resolved_at || (c.status === 'resolved' || c.status === 'closed' ? c.updated_at : null),
        resolution,
      };
    });

    const stats = computeDepartmentStatistics(complaints);
    const durationsHours = [];
    for (const c of complaints) {
      if ((c.status === 'resolved' || c.status === 'closed') && c.created_at && c.resolved_at) {
        const ms = new Date(c.resolved_at).getTime() - new Date(c.created_at).getTime();
        if (Number.isFinite(ms) && ms >= 0) {
          durationsHours.push(ms / (1000 * 60 * 60));
        }
      }
    }
    const avgResolutionHours =
      durationsHours.length > 0
        ? Math.round((durationsHours.reduce((s, h) => s + h, 0) / durationsHours.length) * 10) / 10
        : null;

    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const overdueCount = complaints.filter(
      (c) =>
        !['resolved', 'closed', 'rejected'].includes(c.status) &&
        c.created_at &&
        new Date(c.created_at).getTime() < sevenDaysAgo
    ).length;

    return {
      official: targetOfficial,
      statistics: {
        ...stats,
        avg_resolution_hours: avgResolutionHours,
        overdue_count: overdueCount,
      },
      complaints,
    };
  }

  return {
    fetchDepartmentComplaints,
    fetchDepartmentDashboardData,
    updateComplaintProgress,
    getHodDashboardSummary,
    getHodOfficialDetail,
    getHodCategoryAnalytics,
  };
}

export const defaultOfficialDashboardService = createOfficialDashboardService();
