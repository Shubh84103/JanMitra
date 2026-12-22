-- ============================================================================
-- Migration 004: Add permanent readable tracking_id to complaints
-- Run manually in Supabase SQL Editor.
-- ============================================================================

ALTER TABLE public.complaints
  ADD COLUMN IF NOT EXISTS tracking_id TEXT UNIQUE;

CREATE INDEX IF NOT EXISTS idx_complaints_tracking_id
  ON public.complaints(tracking_id);
