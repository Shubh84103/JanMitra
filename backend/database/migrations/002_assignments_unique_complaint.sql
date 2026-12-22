-- ============================================================================
-- Migration 002: Enforce one active assignment per complaint
-- Optional DB-level safeguard matching backend assignment/reassignment logic.
-- ============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS idx_assignments_complaint_unique
  ON public.assignments(complaint_id);
