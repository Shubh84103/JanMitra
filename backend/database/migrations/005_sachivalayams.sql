-- ============================================================================
-- Migration 005: Grama / Ward Sachivalayams & Assigned Officers
-- Supports Andhra Pradesh and other states using verified administrative records.
-- Run manually in Supabase SQL Editor, then import verified government records.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.sachivalayams (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sachivalayam_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('Grama', 'Ward')),
    state TEXT NOT NULL DEFAULT 'Andhra Pradesh',
    district TEXT NOT NULL,
    mandal TEXT NOT NULL,
    village_or_ward TEXT NOT NULL,
    address TEXT NOT NULL,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    contact_number TEXT,
    is_verified BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.sachivalayam_officers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sachivalayam_id UUID NOT NULL REFERENCES public.sachivalayams(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    designation TEXT NOT NULL,
    department TEXT NOT NULL,
    contact_number TEXT,
    office_contact TEXT,
    is_verified BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sachivalayams_location
  ON public.sachivalayams(state, district, mandal);

CREATE INDEX IF NOT EXISTS idx_sachivalayam_officers_office
  ON public.sachivalayam_officers(sachivalayam_id);

ALTER TABLE public.sachivalayams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sachivalayam_officers ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.sachivalayams TO anon, authenticated;
GRANT SELECT ON public.sachivalayam_officers TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sachivalayams TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sachivalayam_officers TO service_role;

DROP POLICY IF EXISTS "Public can view verified sachivalayams" ON public.sachivalayams;
CREATE POLICY "Public can view verified sachivalayams"
  ON public.sachivalayams
  FOR SELECT
  USING (is_verified = true);

DROP POLICY IF EXISTS "Public can view verified sachivalayam officers" ON public.sachivalayam_officers;
CREATE POLICY "Public can view verified sachivalayam officers"
  ON public.sachivalayam_officers
  FOR SELECT
  USING (is_verified = true);
