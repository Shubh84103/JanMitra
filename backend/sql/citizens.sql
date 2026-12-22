-- JanMitra citizens table for passwordless mobile + OTP authentication.
-- Run this SQL in your Supabase project's SQL Editor.
-- Note: Do NOT add a password column; citizen auth uses mobile number + OTP.

create table if not exists public.citizens (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(trim(full_name)) >= 2),
  phone text not null unique,
  email text,
  preferred_language text not null default 'en' check (preferred_language in ('en', 'te', 'hi')),
  phone_verified boolean not null default true,
  created_at timestamptz not null default now()
);

-- Index for fast duplicate mobile number checks.
create unique index if not exists citizens_phone_unique_idx on public.citizens (phone);

-- Keep direct public anon access disabled; backend accesses via SUPABASE_SERVICE_ROLE_KEY.
alter table public.citizens enable row level security;
