import { supabase } from '../config/supabase.js';
import { AppError } from '../utils/errors.js';

export const VALID_OFFICIAL_DECISIONS = new Set([
  'genuine',
  'needs_info',
  'confirmed_duplicate',
  'suspicious',
  'rejected',
]);

function getAiServiceUrl() {
  return (process.env.AI_SERVICE_URL || 'http://localhost:8000').replace(/\/+$/, '');
}

function getAiTimeoutMs() {
  const parsed = Number.parseInt(process.env.AI_SERVICE_TIMEOUT_MS || '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 10000;
}

export function createVerificationService(db = supabase, fetchImpl = fetch) {
  async function appendAuditLog({
    complaintId,
    actorId = null,
    actorRole = 'system',
    action,
    details = {},
  }) {
    const { data, error } = await db
      .from('grievance_audit_logs')
      .insert({
        complaint_id: complaintId,
        actor_id: actorId,
        actor_role: actorRole,
        action,
        details,
      })
      .select('*')
      .single();

    if (error) {
      return { ok: false, error };
    }
    return { ok: true, entry: data };
  }

  async function fetchComparableGrievances({ limit = 150 } = {}) {
    const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 150, 1), 300);
    const { data: rows, error } = await db
      .from('complaints')
      .select('id, title, description, category, status, latitude, longitude, created_at, citizen_id')
      .order('created_at', { ascending: false })
      .limit(safeLimit);

    if (error) {
      throw new AppError('Failed to fetch comparable grievances', 500, 'DATABASE_ERROR');
    }

    return (rows || []).map((row) => ({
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
  }

  async function analyzeGrievanceWithAi(body) {
    const {
      title,
      description,
      claimed_category,
      latitude,
      longitude,
      city,
      submitted_at,
      context,
      existing_complaints,
      duplicate_threshold,
      image_metadata,
      reporter_history,
    } = body || {};

    if (typeof description !== 'string' || !description.trim()) {
      throw new AppError(
        'Complaint description must be a non-empty string.',
        400,
        'INVALID_DESCRIPTION'
      );
    }

    const aiPayload = { description: description.trim() };
    if (typeof title === 'string' && title.trim()) aiPayload.title = title.trim();
    if (typeof claimed_category === 'string' && claimed_category.trim()) {
      aiPayload.claimed_category = claimed_category.trim();
    }
    if (typeof latitude === 'number' && Number.isFinite(latitude)) aiPayload.latitude = latitude;
    if (typeof longitude === 'number' && Number.isFinite(longitude)) aiPayload.longitude = longitude;
    if (typeof city === 'string' && city.trim()) aiPayload.city = city.trim();
    if (typeof submitted_at === 'string' && submitted_at.trim()) {
      aiPayload.submitted_at = submitted_at.trim();
    }
    if (context && typeof context === 'object' && !Array.isArray(context)) {
      aiPayload.context = context;
    }
    if (image_metadata && typeof image_metadata === 'object' && !Array.isArray(image_metadata)) {
      aiPayload.image_metadata = image_metadata;
    }
    if (Array.isArray(reporter_history)) aiPayload.reporter_history = reporter_history;
    if (typeof duplicate_threshold === 'number') {
      aiPayload.duplicate_threshold = duplicate_threshold;
    }

    let comparisonSource = 'not_requested';
    if (Array.isArray(existing_complaints)) {
      aiPayload.existing_complaints = existing_complaints;
      comparisonSource = 'request_payload';
    } else {
      try {
        aiPayload.existing_complaints = await fetchComparableGrievances({ limit: 150 });
        comparisonSource = 'database';
      } catch {
        comparisonSource = 'database_unavailable';
      }
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), getAiTimeoutMs());

    try {
      const response = await fetchImpl(`${getAiServiceUrl()}/api/ai/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(aiPayload),
        signal: controller.signal,
      });

      let data = {};
      try {
        data = await response.json();
      } catch {
        data = {};
      }

      if (!response.ok) {
        throw new AppError(
          'AI service rejected the analysis request.',
          response.status,
          'AI_SERVICE_ERROR',
          data
        );
      }

      return {
        ...data,
        comparison_source: comparisonSource,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.name === 'AbortError') {
        throw new AppError(
          'AI classification and verification service timed out.',
          504,
          'AI_SERVICE_TIMEOUT'
        );
      }
      throw new AppError(
        'Unable to reach the Python AI service.',
        503,
        'AI_SERVICE_UNREACHABLE'
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async function saveAiAssessment(complaintId, analysis) {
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

    const { data, error } = await db
      .from('grievance_ai_assessments')
      .insert(payload)
      .select('*')
      .single();

    if (error) {
      throw new AppError('Failed to store AI assessment', 500, 'DATABASE_ERROR');
    }
    return data;
  }

  async function addGrievanceFollower({ complaintId, citizenId, note = null }) {
    const { data: complaint, error: cErr } = await db
      .from('complaints')
      .select('id')
      .eq('id', complaintId)
      .maybeSingle();

    if (cErr) {
      throw new AppError('Failed to verify grievance', 500, 'DATABASE_ERROR');
    }
    if (!complaint) {
      throw new AppError('Grievance record was not found.', 404, 'GRIEVANCE_NOT_FOUND');
    }

    const { data: follower, error } = await db
      .from('grievance_followers')
      .upsert(
        {
          complaint_id: complaintId,
          citizen_id: citizenId,
          note: typeof note === 'string' && note.trim() ? note.trim() : null,
        },
        { onConflict: 'complaint_id,citizen_id' }
      )
      .select('*')
      .single();

    if (error) {
      throw new AppError('Failed to follow grievance', 500, 'DATABASE_ERROR');
    }

    await appendAuditLog({
      complaintId,
      actorId: citizenId,
      actorRole: 'citizen',
      action: 'citizen_followed_grievance',
      details: { note_added: Boolean(note && note.trim()) },
    });

    return follower;
  }

  async function listReviewQueue({ riskCategory = null, duplicatesOnly = false, limit = 50 } = {}) {
    const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 50, 1), 200);
    let query = db
      .from('grievance_ai_assessments')
      .select('*, complaints(id, title, description, category, status, priority, latitude, longitude, created_at)')
      .order('created_at', { ascending: false })
      .limit(safeLimit);

    if (riskCategory && ['Low', 'Medium', 'High'].includes(riskCategory)) {
      query = query.eq('risk_category', riskCategory);
    }
    if (duplicatesOnly) {
      query = query.eq('possible_duplicate', true);
    }

    const { data, error } = await query;
    if (error) {
      if (error.code === 'PGRST205' || error.code === '42P01') {
        throw new AppError(
          'Verification tables are not initialized. Execute migration 009_grievance_verification.sql.',
          503,
          'VERIFICATION_TABLES_NOT_INITIALIZED'
        );
      }
      throw new AppError('Failed to fetch review queue', 500, 'DATABASE_ERROR');
    }

    return data || [];
  }

  async function getGrievanceVerificationDetail(complaintId) {
    const { data: complaint, error: cErr } = await db
      .from('complaints')
      .select('*')
      .eq('id', complaintId)
      .maybeSingle();

    if (cErr) {
      throw new AppError('Failed to fetch grievance', 500, 'DATABASE_ERROR');
    }
    if (!complaint) {
      throw new AppError('Grievance record was not found.', 404, 'GRIEVANCE_NOT_FOUND');
    }

    const [assessmentRes, linksRes, decisionsRes, auditRes] = await Promise.all([
      db
        .from('grievance_ai_assessments')
        .select('*')
        .eq('complaint_id', complaintId)
        .order('created_at', { ascending: false })
        .limit(1),
      db
        .from('grievance_links')
        .select('*')
        .or(`source_complaint_id.eq.${complaintId},target_complaint_id.eq.${complaintId}`)
        .order('created_at', { ascending: false }),
      db
        .from('grievance_verification_decisions')
        .select('*')
        .eq('complaint_id', complaintId)
        .order('created_at', { ascending: false }),
      db
        .from('grievance_audit_logs')
        .select('*')
        .eq('complaint_id', complaintId)
        .order('created_at', { ascending: false }),
    ]);

    return {
      complaint,
      assessment: assessmentRes.data?.[0] || null,
      links: linksRes.data || [],
      decisions: decisionsRes.data || [],
      auditHistory: auditRes.data || [],
    };
  }

  async function recordOfficialDecision({
    complaintId,
    decision,
    reason = null,
    linkedComplaintId = null,
    actorId,
    actorRole,
  }) {
    const { data: complaint, error: cErr } = await db
      .from('complaints')
      .select('id')
      .eq('id', complaintId)
      .maybeSingle();

    if (cErr) {
      throw new AppError('Failed to verify grievance', 500, 'DATABASE_ERROR');
    }
    if (!complaint) {
      throw new AppError('Grievance record was not found.', 404, 'GRIEVANCE_NOT_FOUND');
    }

    const normalizedRole =
      actorRole === 'HOD' || actorRole === 'admin' ? 'admin' : 'officer';
    const trimmedReason = typeof reason === 'string' && reason.trim() ? reason.trim() : null;

    const { data: savedDecision, error: decErr } = await db
      .from('grievance_verification_decisions')
      .insert({
        complaint_id: complaintId,
        decision,
        reason: trimmedReason,
        linked_complaint_id: linkedComplaintId || null,
        decided_by_id: actorId,
        decided_by_role: normalizedRole,
      })
      .select('*')
      .single();

    if (decErr || !savedDecision) {
      throw new AppError('Failed to save official decision', 500, 'DATABASE_ERROR');
    }

    // Create confirmed duplicate link without deleting or merging either original complaint.
    if (decision === 'confirmed_duplicate' && linkedComplaintId) {
      await db
        .from('grievance_links')
        .upsert(
          {
            source_complaint_id: complaintId,
            target_complaint_id: linkedComplaintId,
            link_type: 'confirmed_duplicate',
            reason: trimmedReason || 'Confirmed by government official review.',
            created_by_id: actorId,
            created_by_role: normalizedRole,
          },
          { onConflict: 'source_complaint_id,target_complaint_id,link_type' }
        );
    }

    const auditRes = await appendAuditLog({
      complaintId,
      actorId,
      actorRole: normalizedRole,
      action: `official_decision_${decision}`,
      details: {
        decision,
        reason: trimmedReason,
        linked_complaint_id: linkedComplaintId || null,
      },
    });

    return {
      decision: savedDecision,
      auditRecorded: auditRes.ok,
    };
  }

  return {
    analyzeGrievanceWithAi,
    fetchComparableGrievances,
    saveAiAssessment,
    addGrievanceFollower,
    listReviewQueue,
    getGrievanceVerificationDetail,
    recordOfficialDecision,
    appendAuditLog,
  };
}

export const defaultVerificationService = createVerificationService();
