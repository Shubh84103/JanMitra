-- JanMitra AI-Powered Grievance Verification Engine migration.
-- Additive schema compatible with origin/feature/backend:backend/database/schema.sql
-- (tables: public.profiles, public.complaints, public.complaint_groups, public.status_history).
-- Preserves all original complaint records; never auto-deletes or auto-merges grievances.

-- 1. AI VERIFICATION ASSESSMENTS
create table if not exists public.grievance_ai_assessments (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  predicted_category text,
  category_status text,
  recommended_department text,
  priority text check (priority in ('Low', 'Medium', 'High', 'Critical')),
  detected_language text,
  duplicate_evaluated boolean not null default false,
  possible_duplicate boolean not null default false,
  highest_similarity numeric(5,4) not null default 0.0000,
  duplicate_method text,
  duplicate_candidates jsonb not null default '[]'::jsonb,
  risk_category text not null default 'Low' check (risk_category in ('Low', 'Medium', 'High')),
  calibrated_risk_score numeric(5,4),
  is_calibrated boolean not null default false,
  heuristic_risk_index numeric(5,4) not null default 0.0000,
  risk_score_type text not null default 'uncalibrated_heuristic_risk_index',
  warning_signals jsonb not null default '[]'::jsonb,
  recommended_action text not null,
  image_relevance_status text not null default 'no_image_provided',
  screening_method text,
  explanation_summary text,
  raw_assessment jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_assessments_complaint
  on public.grievance_ai_assessments (complaint_id);
create index if not exists idx_ai_assessments_risk
  on public.grievance_ai_assessments (risk_category);
create index if not exists idx_ai_assessments_duplicate
  on public.grievance_ai_assessments (possible_duplicate);

-- 2. LINKS BETWEEN RELATED / DUPLICATE GRIEVANCES (never deletes originals)
create table if not exists public.grievance_links (
  id uuid primary key default gen_random_uuid(),
  source_complaint_id uuid not null references public.complaints(id) on delete cascade,
  target_complaint_id uuid not null references public.complaints(id) on delete cascade,
  link_type text not null check (
    link_type in ('potential_duplicate', 'confirmed_duplicate', 'related', 'citizen_follow')
  ),
  similarity_score numeric(5,4),
  distance_km numeric(8,3),
  reason text,
  created_by_id uuid references public.profiles(id),
  created_by_role text not null default 'system' check (
    created_by_role in ('system', 'citizen', 'officer', 'admin')
  ),
  created_at timestamptz not null default now(),
  constraint grievance_links_distinct_pair check (source_complaint_id <> target_complaint_id)
);

create unique index if not exists idx_grievance_links_unique
  on public.grievance_links (source_complaint_id, target_complaint_id, link_type);
create index if not exists idx_grievance_links_target
  on public.grievance_links (target_complaint_id);

-- 3. CITIZEN FOLLOWERS & SUPPLEMENTARY NOTES
create table if not exists public.grievance_followers (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  citizen_id uuid not null,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_grievance_followers_complaint
  on public.grievance_followers (complaint_id);
create unique index if not exists idx_grievance_followers_unique_pair
  on public.grievance_followers (complaint_id, citizen_id);

-- 4. OFFICIAL VERIFICATION DECISIONS
create table if not exists public.grievance_verification_decisions (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  decision text not null check (
    decision in ('genuine', 'needs_info', 'confirmed_duplicate', 'suspicious', 'rejected')
  ),
  reason text,
  linked_complaint_id uuid references public.complaints(id),
  decided_by_id uuid not null,
  decided_by_role text not null check (decided_by_role in ('officer', 'admin')),
  created_at timestamptz not null default now()
);

create index if not exists idx_verification_decisions_complaint
  on public.grievance_verification_decisions (complaint_id);

-- 5. APPEND-ONLY VERIFICATION AUDIT HISTORY
create table if not exists public.grievance_audit_logs (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  actor_id uuid,
  actor_role text not null check (actor_role in ('system', 'citizen', 'officer', 'admin')),
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_verification_audit_complaint
  on public.grievance_audit_logs (complaint_id, created_at desc);

-- Enable Row Level Security (backend connects with SUPABASE_SERVICE_ROLE_KEY only)
alter table public.grievance_ai_assessments enable row level security;
alter table public.grievance_links enable row level security;
alter table public.grievance_followers enable row level security;
alter table public.grievance_verification_decisions enable row level security;
alter table public.grievance_audit_logs enable row level security;
