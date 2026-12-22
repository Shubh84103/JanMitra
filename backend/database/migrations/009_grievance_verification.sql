-- ============================================================================
-- Migration 009: AI Grievance Verification Engine (Additive)
-- Compatible with existing public.complaints, public.profiles, and
-- public.official_accounts. Preserves all original complaint records;
-- never auto-deletes or auto-merges grievances.
-- ============================================================================

-- 1. AI VERIFICATION ASSESSMENTS
CREATE TABLE IF NOT EXISTS public.grievance_ai_assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    complaint_id UUID NOT NULL REFERENCES public.complaints(id) ON DELETE CASCADE,
    predicted_category TEXT,
    category_status TEXT,
    recommended_department TEXT,
    priority TEXT CHECK (priority IN ('Low', 'Medium', 'High', 'Critical')),
    detected_language TEXT,
    duplicate_evaluated BOOLEAN NOT NULL DEFAULT FALSE,
    possible_duplicate BOOLEAN NOT NULL DEFAULT FALSE,
    highest_similarity NUMERIC(5,4) NOT NULL DEFAULT 0.0000,
    duplicate_method TEXT,
    duplicate_candidates JSONB NOT NULL DEFAULT '[]'::jsonb,
    risk_category TEXT NOT NULL DEFAULT 'Low' CHECK (risk_category IN ('Low', 'Medium', 'High')),
    calibrated_risk_score NUMERIC(5,4),
    is_calibrated BOOLEAN NOT NULL DEFAULT FALSE,
    heuristic_risk_index NUMERIC(5,4) NOT NULL DEFAULT 0.0000,
    risk_score_type TEXT NOT NULL DEFAULT 'uncalibrated_heuristic_risk_index',
    warning_signals JSONB NOT NULL DEFAULT '[]'::jsonb,
    recommended_action TEXT NOT NULL,
    image_relevance_status TEXT NOT NULL DEFAULT 'no_image_provided',
    screening_method TEXT,
    explanation_summary TEXT,
    raw_assessment JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_assessments_complaint
  ON public.grievance_ai_assessments(complaint_id);
CREATE INDEX IF NOT EXISTS idx_ai_assessments_risk
  ON public.grievance_ai_assessments(risk_category);
CREATE INDEX IF NOT EXISTS idx_ai_assessments_duplicate
  ON public.grievance_ai_assessments(possible_duplicate);

-- 2. LINKS BETWEEN RELATED / DUPLICATE GRIEVANCES (never deletes originals)
CREATE TABLE IF NOT EXISTS public.grievance_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_complaint_id UUID NOT NULL REFERENCES public.complaints(id) ON DELETE CASCADE,
    target_complaint_id UUID NOT NULL REFERENCES public.complaints(id) ON DELETE CASCADE,
    link_type TEXT NOT NULL CHECK (
        link_type IN ('potential_duplicate', 'confirmed_duplicate', 'related', 'citizen_follow')
    ),
    similarity_score NUMERIC(5,4),
    distance_km NUMERIC(8,3),
    reason TEXT,
    created_by_id UUID,
    created_by_role TEXT NOT NULL DEFAULT 'system' CHECK (
        created_by_role IN ('system', 'citizen', 'officer', 'admin')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT grievance_links_distinct_pair CHECK (source_complaint_id <> target_complaint_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_grievance_links_unique
  ON public.grievance_links(source_complaint_id, target_complaint_id, link_type);
CREATE INDEX IF NOT EXISTS idx_grievance_links_target
  ON public.grievance_links(target_complaint_id);

-- 3. CITIZEN FOLLOWERS & SUPPLEMENTARY NOTES
CREATE TABLE IF NOT EXISTS public.grievance_followers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    complaint_id UUID NOT NULL REFERENCES public.complaints(id) ON DELETE CASCADE,
    citizen_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_grievance_followers_complaint
  ON public.grievance_followers(complaint_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_grievance_followers_unique_pair
  ON public.grievance_followers(complaint_id, citizen_id);

-- 4. OFFICIAL VERIFICATION DECISIONS
CREATE TABLE IF NOT EXISTS public.grievance_verification_decisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    complaint_id UUID NOT NULL REFERENCES public.complaints(id) ON DELETE CASCADE,
    decision TEXT NOT NULL CHECK (
        decision IN ('genuine', 'needs_info', 'confirmed_duplicate', 'suspicious', 'rejected')
    ),
    reason TEXT,
    linked_complaint_id UUID REFERENCES public.complaints(id),
    decided_by_id UUID NOT NULL,
    decided_by_role TEXT NOT NULL CHECK (decided_by_role IN ('officer', 'admin')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verification_decisions_complaint
  ON public.grievance_verification_decisions(complaint_id);

-- 5. APPEND-ONLY VERIFICATION AUDIT HISTORY
CREATE TABLE IF NOT EXISTS public.grievance_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    complaint_id UUID NOT NULL REFERENCES public.complaints(id) ON DELETE CASCADE,
    actor_id UUID,
    actor_role TEXT NOT NULL CHECK (actor_role IN ('system', 'citizen', 'officer', 'admin')),
    action TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verification_audit_complaint
  ON public.grievance_audit_logs(complaint_id, created_at DESC);

-- Enable Row Level Security & grant backend service_role access
ALTER TABLE public.grievance_ai_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grievance_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grievance_followers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grievance_verification_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grievance_audit_logs ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.grievance_ai_assessments TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.grievance_links TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.grievance_followers TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.grievance_verification_decisions TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.grievance_audit_logs TO service_role;
