-- ============================================================================
-- Migration 006: Before & After Grievance Resolution Tracking
-- Preserves original citizen before_photo_url and links resolution details.
-- ============================================================================

ALTER TABLE public.complaints
  ADD COLUMN IF NOT EXISTS before_photo_url TEXT;

CREATE TABLE IF NOT EXISTS public.complaint_resolutions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    complaint_id UUID NOT NULL UNIQUE REFERENCES public.complaints(id) ON DELETE CASCADE,
    resolved_by UUID REFERENCES public.profiles(id),
    department_id UUID REFERENCES public.departments(id),
    department_name TEXT,
    action_taken TEXT,
    resolution_description TEXT NOT NULL,
    after_photo_url TEXT,
    verification_status TEXT NOT NULL DEFAULT 'verified'
        CHECK (verification_status IN ('pending', 'verified', 'rejected')),
    resolved_at TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_complaint_resolutions_complaint
  ON public.complaint_resolutions(complaint_id);

ALTER TABLE public.complaint_resolutions ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.complaint_resolutions TO service_role;
GRANT SELECT ON public.complaint_resolutions TO authenticated;

DROP POLICY IF EXISTS "Users can view resolutions for accessible complaints" ON public.complaint_resolutions;
CREATE POLICY "Users can view resolutions for accessible complaints"
  ON public.complaint_resolutions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.complaints c
      WHERE c.id = complaint_resolutions.complaint_id
        AND (
          c.citizen_id = auth.uid()
          OR public.get_current_user_role() = 'admin'
          OR EXISTS (
            SELECT 1 FROM public.assignments a
            WHERE a.complaint_id = c.id
              AND a.officer_id = auth.uid()
          )
        )
    )
  );
