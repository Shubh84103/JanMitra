-- ============================================================================
-- Migration 003: Row Level Security (RLS) Policies for Remaining Tables
-- Prerequisite: Run backend/database/rls_profiles.sql first (defines get_current_user_role()).
-- Run manually in Supabase SQL Editor before enabling direct client-side queries.
-- ============================================================================

-- 1. DEPARTMENTS (read-only for authenticated users; admin-managed via backend)
DROP POLICY IF EXISTS "Authenticated users can view departments" ON public.departments;
CREATE POLICY "Authenticated users can view departments"
  ON public.departments
  FOR SELECT
  TO authenticated
  USING (true);

-- 2. COMPLAINTS
DROP POLICY IF EXISTS "Citizens can view own complaints" ON public.complaints;
DROP POLICY IF EXISTS "Citizens can insert own complaints" ON public.complaints;
DROP POLICY IF EXISTS "Officers can view assigned complaints" ON public.complaints;
DROP POLICY IF EXISTS "Admins can manage all complaints" ON public.complaints;

CREATE POLICY "Citizens can view own complaints"
  ON public.complaints
  FOR SELECT
  TO authenticated
  USING (auth.uid() = citizen_id);

CREATE POLICY "Citizens can insert own complaints"
  ON public.complaints
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = citizen_id
    AND status = 'submitted'
  );

CREATE POLICY "Officers can view assigned complaints"
  ON public.complaints
  FOR SELECT
  TO authenticated
  USING (
    public.get_current_user_role() = 'officer'
    AND EXISTS (
      SELECT 1 FROM public.assignments a
      WHERE a.complaint_id = complaints.id
        AND a.officer_id = auth.uid()
    )
  );

CREATE POLICY "Admins can manage all complaints"
  ON public.complaints
  FOR ALL
  TO authenticated
  USING (public.get_current_user_role() = 'admin')
  WITH CHECK (public.get_current_user_role() = 'admin');

-- 3. ASSIGNMENTS
DROP POLICY IF EXISTS "Officers can view own assignments" ON public.assignments;
DROP POLICY IF EXISTS "Admins can manage assignments" ON public.assignments;

CREATE POLICY "Officers can view own assignments"
  ON public.assignments
  FOR SELECT
  TO authenticated
  USING (auth.uid() = officer_id);

CREATE POLICY "Admins can manage assignments"
  ON public.assignments
  FOR ALL
  TO authenticated
  USING (public.get_current_user_role() = 'admin')
  WITH CHECK (public.get_current_user_role() = 'admin');

-- 4. STATUS HISTORY
DROP POLICY IF EXISTS "Users can view history of accessible complaints" ON public.status_history;
DROP POLICY IF EXISTS "Admins can manage status history" ON public.status_history;

CREATE POLICY "Users can view history of accessible complaints"
  ON public.status_history
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.complaints c
      WHERE c.id = status_history.complaint_id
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

CREATE POLICY "Admins can manage status history"
  ON public.status_history
  FOR ALL
  TO authenticated
  USING (public.get_current_user_role() = 'admin')
  WITH CHECK (public.get_current_user_role() = 'admin');

-- 5. NOTIFICATIONS
DROP POLICY IF EXISTS "Users can view own notifications" ON public.notifications;
DROP POLICY IF EXISTS "Users can mark own notifications read" ON public.notifications;

CREATE POLICY "Users can view own notifications"
  ON public.notifications
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can mark own notifications read"
  ON public.notifications
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 6. COMPLAINT GROUPS (admin-only until clustering module is implemented)
DROP POLICY IF EXISTS "Admins can manage complaint groups" ON public.complaint_groups;
CREATE POLICY "Admins can manage complaint groups"
  ON public.complaint_groups
  FOR ALL
  TO authenticated
  USING (public.get_current_user_role() = 'admin')
  WITH CHECK (public.get_current_user_role() = 'admin');
