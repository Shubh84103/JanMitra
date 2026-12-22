import { getDatabaseConfig } from './citizenStore.js';

function supabaseHeaders(serviceRoleKey, extra = {}) {
  return {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

function dbNotConfigured(action = 'perform this operation') {
  return {
    ok: false,
    httpStatus: 503,
    code: 'DATABASE_NOT_CONFIGURED',
    message:
      `Database is not configured on the backend to ${action}. ` +
      'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in backend/.env and run backend/sql/verification_engine.sql.',
  };
}

export async function fetchComparableGrievances({ limit = 100, fetchImpl = fetch } = {}) {
  const config = getDatabaseConfig();
  if (!config.configured) return dbNotConfigured('load existing grievances');

  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 100, 1), 300);
  const endpoint =
    `${config.supabaseUrl}/rest/v1/complaints` +
    `?select=id,title,description,category,status,latitude,longitude,created_at,citizen_id` +
    `&order=created_at.desc&limit=${safeLimit}`;

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'GET',
      headers: supabaseHeaders(config.serviceRoleKey),
    });
  } catch {
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: 'Unable to reach Supabase while loading comparable grievances.',
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: `Failed to fetch comparable grievances (status ${response.status}).`,
    };
  }

  const rows = await response.json();
  const records = (Array.isArray(rows) ? rows : []).map((row) => ({
    id: row.id,
    title: row.title || '',
    description: row.description || '',
    category: row.category || null,
    status: row.status || 'submitted',
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    submitted_at: row.created_at || null,
    citizen_id: row.citizen_id || null,
  }));

  return { ok: true, records };
}

export async function saveAiAssessment(complaintId, analysis, { fetchImpl = fetch } = {}) {
  const config = getDatabaseConfig();
  if (!config.configured) return dbNotConfigured('store AI assessment');

  const dup = analysis?.duplicate || {};
  const scr = analysis?.suspicious_screening || {};
  const payload = {
    complaint_id: complaintId,
    predicted_category: analysis?.category || null,
    category_status: analysis?.category_status || null,
    recommended_department: analysis?.recommended_department || null,
    priority: analysis?.priority || null,
    detected_language: analysis?.language?.detected_language || null,
    duplicate_evaluated: Boolean(dup.evaluated),
    possible_duplicate: Boolean(dup.possible_duplicate || dup.is_duplicate),
    highest_similarity: typeof dup.highest_similarity === 'number' ? dup.highest_similarity : 0,
    duplicate_method: dup.method || null,
    duplicate_candidates: Array.isArray(dup.similar_complaints) ? dup.similar_complaints : [],
    risk_category: scr.risk_category || 'Low',
    calibrated_risk_score: typeof scr.risk_score === 'number' ? scr.risk_score : null,
    is_calibrated: Boolean(scr.is_calibrated),
    heuristic_risk_index:
      typeof scr.heuristic_risk_index === 'number' ? scr.heuristic_risk_index : 0,
    risk_score_type: scr.risk_score_type || 'uncalibrated_heuristic_risk_index',
    warning_signals: Array.isArray(scr.warning_signals) ? scr.warning_signals : [],
    recommended_action: scr.recommended_action || 'Continue normal processing.',
    image_relevance_status: scr.image_relevance_status || 'no_image_provided',
    screening_method: scr.method || null,
    explanation_summary: analysis?.explanation?.overall_summary || null,
    raw_assessment: analysis || {},
  };

  let response;
  try {
    response = await fetchImpl(`${config.supabaseUrl}/rest/v1/grievance_ai_assessments`, {
      method: 'POST',
      headers: supabaseHeaders(config.serviceRoleKey, { Prefer: 'return=representation' }),
      body: JSON.stringify(payload),
    });
  } catch {
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: 'Unable to reach Supabase while saving AI assessment.',
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: `Failed to store AI assessment (status ${response.status}).`,
    };
  }

  const rows = await response.json();
  return { ok: true, httpStatus: 201, assessment: Array.isArray(rows) ? rows[0] : rows };
}

export async function addGrievanceFollower(
  { complaintId, citizenId, note = null },
  { fetchImpl = fetch } = {}
) {
  const config = getDatabaseConfig();
  if (!config.configured) return dbNotConfigured('follow a grievance');

  let response;
  try {
    response = await fetchImpl(`${config.supabaseUrl}/rest/v1/grievance_followers`, {
      method: 'POST',
      headers: supabaseHeaders(config.serviceRoleKey, {
        Prefer: 'return=representation,resolution=merge-duplicates',
      }),
      body: JSON.stringify({
        complaint_id: complaintId,
        citizen_id: citizenId,
        note: note ? note.trim() : null,
      }),
    });
  } catch {
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: 'Unable to reach Supabase while following the grievance.',
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: `Failed to save follow record (status ${response.status}).`,
    };
  }

  await appendAuditLog(
    {
      complaintId,
      actorId: citizenId,
      actorRole: 'citizen',
      action: 'citizen_followed_grievance',
      details: { note_added: Boolean(note && note.trim()) },
    },
    { fetchImpl }
  );

  const rows = await response.json();
  return { ok: true, httpStatus: 201, follower: Array.isArray(rows) ? rows[0] : rows };
}

export async function listReviewQueue(
  { riskCategory = null, duplicatesOnly = false, limit = 50 } = {},
  { fetchImpl = fetch } = {}
) {
  const config = getDatabaseConfig();
  if (!config.configured) return dbNotConfigured('load the official review queue');

  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 50, 1), 200);
  const filters = [];
  if (riskCategory && ['Low', 'Medium', 'High'].includes(riskCategory)) {
    filters.push(`risk_category=eq.${encodeURIComponent(riskCategory)}`);
  }
  if (duplicatesOnly) {
    filters.push('possible_duplicate=eq.true');
  }
  const query = filters.length ? `&${filters.join('&')}` : '';
  const endpoint =
    `${config.supabaseUrl}/rest/v1/grievance_ai_assessments` +
    `?select=*,complaints(id,title,description,category,status,priority,latitude,longitude,created_at)` +
    `${query}&order=created_at.desc&limit=${safeLimit}`;

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'GET',
      headers: supabaseHeaders(config.serviceRoleKey),
    });
  } catch {
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: 'Unable to reach Supabase while loading review queue.',
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: `Failed to fetch review queue (status ${response.status}).`,
    };
  }

  const rows = await response.json();
  return { ok: true, items: Array.isArray(rows) ? rows : [] };
}

export async function getGrievanceVerificationDetail(complaintId, { fetchImpl = fetch } = {}) {
  const config = getDatabaseConfig();
  if (!config.configured) return dbNotConfigured('load verification details');

  const headers = supabaseHeaders(config.serviceRoleKey);
  const encodedId = encodeURIComponent(complaintId);

  try {
    const [complaintRes, assessmentRes, linksRes, decisionsRes, auditRes] = await Promise.all([
      fetchImpl(`${config.supabaseUrl}/rest/v1/complaints?id=eq.${encodedId}&limit=1`, { headers }),
      fetchImpl(
        `${config.supabaseUrl}/rest/v1/grievance_ai_assessments?complaint_id=eq.${encodedId}&order=created_at.desc&limit=1`,
        { headers }
      ),
      fetchImpl(
        `${config.supabaseUrl}/rest/v1/grievance_links?or=(source_complaint_id.eq.${encodedId},target_complaint_id.eq.${encodedId})&order=created_at.desc`,
        { headers }
      ),
      fetchImpl(
        `${config.supabaseUrl}/rest/v1/grievance_verification_decisions?complaint_id=eq.${encodedId}&order=created_at.desc`,
        { headers }
      ),
      fetchImpl(
        `${config.supabaseUrl}/rest/v1/grievance_audit_logs?complaint_id=eq.${encodedId}&order=created_at.desc`,
        { headers }
      ),
    ]);

    if (!complaintRes.ok) {
      return {
        ok: false,
        httpStatus: 502,
        code: 'DATABASE_ERROR',
        message: `Failed to fetch complaint (status ${complaintRes.status}).`,
      };
    }

    const complaints = await complaintRes.json();
    const complaint = Array.isArray(complaints) ? complaints[0] || null : null;
    if (!complaint) {
      return {
        ok: false,
        httpStatus: 404,
        code: 'GRIEVANCE_NOT_FOUND',
        message: 'Grievance record was not found.',
      };
    }

    const assessments = assessmentRes.ok ? await assessmentRes.json() : [];
    const links = linksRes.ok ? await linksRes.json() : [];
    const decisions = decisionsRes.ok ? await decisionsRes.json() : [];
    const auditHistory = auditRes.ok ? await auditRes.json() : [];

    return {
      ok: true,
      detail: {
        complaint,
        assessment: Array.isArray(assessments) ? assessments[0] || null : null,
        links: Array.isArray(links) ? links : [],
        decisions: Array.isArray(decisions) ? decisions : [],
        auditHistory: Array.isArray(auditHistory) ? auditHistory : [],
      },
    };
  } catch {
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: 'Unable to reach Supabase while loading verification details.',
    };
  }
}

export async function recordOfficialDecision(
  { complaintId, decision, reason = null, linkedComplaintId = null, actorId, actorRole },
  { fetchImpl = fetch } = {}
) {
  const config = getDatabaseConfig();
  if (!config.configured) return dbNotConfigured('record verification decisions');

  const headers = supabaseHeaders(config.serviceRoleKey, { Prefer: 'return=representation' });
  let decisionRes;
  try {
    decisionRes = await fetchImpl(
      `${config.supabaseUrl}/rest/v1/grievance_verification_decisions`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          complaint_id: complaintId,
          decision,
          reason: reason ? reason.trim() : null,
          linked_complaint_id: linkedComplaintId || null,
          decided_by_id: actorId,
          decided_by_role: actorRole,
        }),
      }
    );
  } catch {
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: 'Unable to reach Supabase while saving official decision.',
    };
  }

  if (!decisionRes.ok) {
    return {
      ok: false,
      httpStatus: 502,
      code: 'DATABASE_ERROR',
      message: `Failed to save official decision (status ${decisionRes.status}).`,
    };
  }

  // Create confirmed duplicate link without deleting or merging either record.
  if (decision === 'confirmed_duplicate' && linkedComplaintId) {
    await fetchImpl(`${config.supabaseUrl}/rest/v1/grievance_links`, {
      method: 'POST',
      headers: supabaseHeaders(config.serviceRoleKey, {
        Prefer: 'return=minimal,resolution=merge-duplicates',
      }),
      body: JSON.stringify({
        source_complaint_id: complaintId,
        target_complaint_id: linkedComplaintId,
        link_type: 'confirmed_duplicate',
        reason: reason ? reason.trim() : 'Confirmed by government official review.',
        created_by_id: actorId,
        created_by_role: actorRole,
      }),
    }).catch(() => {});
  }

  const auditRes = await appendAuditLog(
    {
      complaintId,
      actorId,
      actorRole,
      action: `official_decision_${decision}`,
      details: {
        decision,
        reason: reason ? reason.trim() : null,
        linked_complaint_id: linkedComplaintId || null,
      },
    },
    { fetchImpl }
  );

  const rows = await decisionRes.json();
  return {
    ok: true,
    httpStatus: 201,
    decision: Array.isArray(rows) ? rows[0] : rows,
    auditRecorded: auditRes.ok,
  };
}

export async function appendAuditLog(
  { complaintId, actorId = null, actorRole = 'system', action, details = {} },
  { fetchImpl = fetch } = {}
) {
  const config = getDatabaseConfig();
  if (!config.configured) return dbNotConfigured('append audit history');

  try {
    const response = await fetchImpl(`${config.supabaseUrl}/rest/v1/grievance_audit_logs`, {
      method: 'POST',
      headers: supabaseHeaders(config.serviceRoleKey, { Prefer: 'return=representation' }),
      body: JSON.stringify({
        complaint_id: complaintId,
        actor_id: actorId,
        actor_role: actorRole,
        action,
        details,
      }),
    });
    if (!response.ok) {
      return { ok: false, httpStatus: 502, code: 'DATABASE_ERROR' };
    }
    const rows = await response.json();
    return { ok: true, entry: Array.isArray(rows) ? rows[0] : rows };
  } catch {
    return { ok: false, httpStatus: 502, code: 'DATABASE_ERROR' };
  }
}
