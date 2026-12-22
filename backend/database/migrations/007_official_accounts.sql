-- ============================================================================
-- Migration 007: Official & HOD Portal Accounts
-- Stores government-issued UID credentials for OFFICIAL and HOD portals.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.official_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    uid TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('OFFICIAL', 'HOD')),
    department TEXT NOT NULL,
    designation TEXT NOT NULL,
    assigned_area TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_official_accounts_uid
  ON public.official_accounts(uid);

CREATE INDEX IF NOT EXISTS idx_official_accounts_role_department
  ON public.official_accounts(role, department);

ALTER TABLE public.official_accounts ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.official_accounts TO service_role;
