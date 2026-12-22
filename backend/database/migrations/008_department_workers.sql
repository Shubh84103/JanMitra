-- ============================================================================
-- Migration 008: Department Workers & Grievance Assignments
-- Tracks field staff, availability statuses, and grievance task links.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.department_workers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    designation TEXT NOT NULL,
    department TEXT NOT NULL,
    assigned_area TEXT NOT NULL,
    contact_number TEXT,
    availability_status TEXT NOT NULL DEFAULT 'Available'
        CHECK (availability_status IN ('Available', 'Assigned', 'On Duty', 'On Leave', 'Inactive')),
    current_task TEXT,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.worker_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id UUID NOT NULL REFERENCES public.department_workers(id) ON DELETE CASCADE,
    complaint_id UUID NOT NULL REFERENCES public.complaints(id) ON DELETE CASCADE,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    task_progress TEXT,
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'completed')),
    UNIQUE (worker_id, complaint_id)
);

CREATE INDEX IF NOT EXISTS idx_department_workers_dept_area
  ON public.department_workers(department, assigned_area, availability_status);

CREATE INDEX IF NOT EXISTS idx_worker_assignments_worker
  ON public.worker_assignments(worker_id, status);

ALTER TABLE public.department_workers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.worker_assignments ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.department_workers TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.worker_assignments TO service_role;
