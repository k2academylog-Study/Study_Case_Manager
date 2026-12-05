-- Neon Setup part4.sql — Run in order (part1 -> part5) in Neon SQL Editor.

-- =============================================================================
-- Migration: 202611300001_psychologist_portal.sql
-- =============================================================================
-- Additive, backward-compatible migration for SCM Psychologist Portal & Student Guidance Management
-- Preserves all existing admin, staff, academic, report, and AI agent tables and workflows.

BEGIN;

-- 1. Extend user_roles and role_permissions role CHECK constraints to allow 'psychologist'
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.user_roles'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.user_roles DROP CONSTRAINT %I', c.conname);
  END LOOP;
  ALTER TABLE public.user_roles
    ADD CONSTRAINT user_roles_role_check CHECK (role IN ('admin', 'staff', 'psychologist'));

  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.role_permissions'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.role_permissions DROP CONSTRAINT %I', c.conname);
  END LOOP;
  ALTER TABLE public.role_permissions
    ADD CONSTRAINT role_permissions_role_check CHECK (role IN ('admin', 'staff', 'psychologist'));
END $$;

-- 2. Track first-login forced password change state on profiles (server-side enforcement)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

-- 3. Immutable word count helper for enforcing 250-word limit at DB layer
CREATE OR REPLACE FUNCTION public.word_count(p_text text)
RETURNS int
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_text IS NULL OR btrim(p_text) = '' THEN 0
    ELSE cardinality(regexp_split_to_array(btrim(p_text), E'\\s+'))
  END;
$$;
REVOKE ALL ON FUNCTION public.word_count(text) FROM public;
GRANT EXECUTE ON FUNCTION public.word_count(text) TO authenticated, service_role;

-- 4. Update current_actor / role helpers safely
CREATE OR REPLACE FUNCTION public.current_actor()
RETURNS TABLE(institution_id uuid, role text, staff_id uuid, display_name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.institution_id, r.role, p.staff_id, p.display_name
  FROM public.profiles p
  JOIN public.user_roles r ON r.profile_id = p.id
  LEFT JOIN public.staff s ON s.id = p.staff_id
  WHERE p.user_id = auth.uid()
    AND p.active
    AND (
      r.role = 'admin'
      OR (r.role = 'staff' AND p.staff_id IS NOT NULL AND s.active)
      OR (r.role = 'psychologist' AND p.staff_id IS NOT NULL AND s.active)
    );
$$;

CREATE OR REPLACE FUNCTION public.actor_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT role FROM public.current_actor();
$$;

-- Restrict teaching capabilities so psychologists do NOT inherit teaching staff permissions
CREATE OR REPLACE FUNCTION public.actor_permission(capability text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.actor_admin()
    OR (
      public.actor_role() = 'staff'
      AND public.actor_staff() IS NOT NULL
      AND coalesce((
        SELECT enabled
        FROM public.role_permissions
        WHERE institution_id = public.actor_institution()
          AND role = 'staff'
          AND permission = capability
      ), true)
    );
$$;

-- 5. Core Psychology Tables
CREATE TABLE IF NOT EXISTS public.psychologist_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  user_id uuid UNIQUE REFERENCES auth.users(id),
  staff_id uuid NOT NULL,
  FOREIGN KEY (staff_id, institution_id) REFERENCES public.staff(id, institution_id),
  qualification text,
  designation text,
  account_status text NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institution_id, staff_id),
  UNIQUE (id, institution_id)
);
ALTER TABLE public.psychologist_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychologist_profiles FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psychologist_profiles_inst_idx ON public.psychologist_profiles(institution_id, created_at DESC);
DROP TRIGGER IF EXISTS touch_psychologist_profiles ON public.psychologist_profiles;
CREATE TRIGGER touch_psychologist_profiles BEFORE UPDATE ON public.psychologist_profiles FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.psychologist_scope_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  psychologist_id uuid NOT NULL,
  FOREIGN KEY (psychologist_id, institution_id) REFERENCES public.psychologist_profiles(id, institution_id) ON DELETE CASCADE,
  class_id uuid,
  FOREIGN KEY (class_id, institution_id) REFERENCES public.classes(id, institution_id) ON DELETE CASCADE,
  batch_id uuid,
  FOREIGN KEY (batch_id, institution_id) REFERENCES public.batches(id, institution_id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES auth.users(id),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true,
  CHECK (class_id IS NOT NULL OR batch_id IS NOT NULL),
  UNIQUE (institution_id, psychologist_id, class_id, batch_id)
);
ALTER TABLE public.psychologist_scope_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychologist_scope_assignments FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_scope_inst_idx ON public.psychologist_scope_assignments(institution_id, psychologist_id);

CREATE TABLE IF NOT EXISTS public.psychologist_student_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  psychologist_id uuid NOT NULL,
  FOREIGN KEY (psychologist_id, institution_id) REFERENCES public.psychologist_profiles(id, institution_id) ON DELETE CASCADE,
  student_id uuid NOT NULL,
  FOREIGN KEY (student_id, institution_id) REFERENCES public.students(id, institution_id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES auth.users(id),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (institution_id, psychologist_id, student_id)
);
ALTER TABLE public.psychologist_student_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychologist_student_assignments FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_student_assign_idx ON public.psychologist_student_assignments(institution_id, psychologist_id, student_id);

CREATE TABLE IF NOT EXISTS public.psychology_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  psychologist_id uuid NOT NULL,
  FOREIGN KEY (psychologist_id, institution_id) REFERENCES public.psychologist_profiles(id, institution_id),
  student_id uuid NOT NULL,
  FOREIGN KEY (student_id, institution_id) REFERENCES public.students(id, institution_id),
  academic_year_id uuid,
  FOREIGN KEY (academic_year_id, institution_id) REFERENCES public.academic_years(id, institution_id),
  assessment_date date NOT NULL,
  assessment_month text NOT NULL CHECK (assessment_month ~ '^[0-9]{4}-[0-9]{2}$'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'completed', 'revised', 'archived')),
  overall_monthly_rating smallint CHECK (overall_monthly_rating IS NULL OR overall_monthly_rating BETWEEN 1 AND 5),
  revision_number int NOT NULL DEFAULT 1 CHECK (revision_number >= 1),
  parent_assessment_id uuid REFERENCES public.psychology_assessments(id),
  request_id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institution_id, psychologist_id, request_id),
  UNIQUE (id, institution_id)
);
ALTER TABLE public.psychology_assessments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychology_assessments FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_assessments_lookup_idx ON public.psychology_assessments(institution_id, psychologist_id, student_id, assessment_date DESC);
DROP TRIGGER IF EXISTS touch_psychology_assessments ON public.psychology_assessments;
CREATE TRIGGER touch_psychology_assessments BEFORE UPDATE ON public.psychology_assessments FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.psychology_assessment_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  assessment_id uuid NOT NULL,
  FOREIGN KEY (assessment_id, institution_id) REFERENCES public.psychology_assessments(id, institution_id) ON DELETE CASCADE,
  section_key text NOT NULL CHECK (section_key IN (
    'emotional_wellbeing',
    'learning_attitude',
    'attention_concentration',
    'social_behaviour',
    'personality_development',
    'academic_psychology',
    'support_intervention',
    'monthly_assessment'
  )),
  selected_observations text[] NOT NULL DEFAULT '{}',
  observation_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  manual_notes text NOT NULL DEFAULT '' CHECK (public.word_count(manual_notes) <= 250),
  is_completed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (assessment_id, section_key)
);
ALTER TABLE public.psychology_assessment_sections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychology_assessment_sections FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_sections_assessment_idx ON public.psychology_assessment_sections(assessment_id);
DROP TRIGGER IF EXISTS touch_psychology_assessment_sections ON public.psychology_assessment_sections;
CREATE TRIGGER touch_psychology_assessment_sections BEFORE UPDATE ON public.psychology_assessment_sections FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.psychology_monthly_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  assessment_id uuid NOT NULL,
  FOREIGN KEY (assessment_id, institution_id) REFERENCES public.psychology_assessments(id, institution_id) ON DELETE CASCADE,
  assessment_area text NOT NULL CHECK (assessment_area IN (
    'emotional_wellbeing',
    'learning_attitude',
    'attention_concentration',
    'social_behaviour',
    'personality_development',
    'academic_psychology',
    'support_intervention_progress'
  )),
  rating smallint CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (assessment_id, assessment_area)
);
ALTER TABLE public.psychology_monthly_ratings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychology_monthly_ratings FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_ratings_assessment_idx ON public.psychology_monthly_ratings(assessment_id);
DROP TRIGGER IF EXISTS touch_psychology_monthly_ratings ON public.psychology_monthly_ratings;
CREATE TRIGGER touch_psychology_monthly_ratings BEFORE UPDATE ON public.psychology_monthly_ratings FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.student_stress_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  student_id uuid NOT NULL,
  FOREIGN KEY (student_id, institution_id) REFERENCES public.students(id, institution_id),
  psychologist_id uuid NOT NULL,
  FOREIGN KEY (psychologist_id, institution_id) REFERENCES public.psychologist_profiles(id, institution_id),
  stress_level smallint CHECK (stress_level IS NULL OR stress_level BETWEEN 1 AND 5),
  assessment_date date NOT NULL,
  observation_source text NOT NULL DEFAULT 'psychologist_observation',
  confidential_notes text,
  next_review_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, institution_id)
);
ALTER TABLE public.student_stress_assessments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.student_stress_assessments FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS student_stress_lookup_idx ON public.student_stress_assessments(institution_id, student_id, assessment_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS public.psychology_guidance_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  psychologist_id uuid NOT NULL,
  FOREIGN KEY (psychologist_id, institution_id) REFERENCES public.psychologist_profiles(id, institution_id),
  student_id uuid NOT NULL,
  FOREIGN KEY (student_id, institution_id) REFERENCES public.students(id, institution_id),
  assessment_id uuid REFERENCES public.psychology_assessments(id),
  stress_assessment_id uuid REFERENCES public.student_stress_assessments(id),
  report_title text NOT NULL,
  report_date date NOT NULL,
  next_review_date date,
  approved_report_content jsonb NOT NULL DEFAULT '{}'::jsonb,
  student_approved_content jsonb,
  shared_stress_level smallint CHECK (shared_stress_level IS NULL OR shared_stress_level BETWEEN 1 AND 5),
  share_stress_level boolean NOT NULL DEFAULT false,
  share_stress_trend boolean NOT NULL DEFAULT false,
  share_with_student boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'updated', 'access_revoked', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, institution_id)
);
ALTER TABLE public.psychology_guidance_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychology_guidance_reports FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_guidance_lookup_idx ON public.psychology_guidance_reports(institution_id, psychologist_id, student_id, report_date DESC);
DROP TRIGGER IF EXISTS touch_psychology_guidance_reports ON public.psychology_guidance_reports;
CREATE TRIGGER touch_psychology_guidance_reports BEFORE UPDATE ON public.psychology_guidance_reports FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.psychology_report_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  psychologist_id uuid NOT NULL,
  FOREIGN KEY (psychologist_id, institution_id) REFERENCES public.psychologist_profiles(id, institution_id),
  student_id uuid NOT NULL,
  FOREIGN KEY (student_id, institution_id) REFERENCES public.students(id, institution_id),
  resource_type text NOT NULL CHECK (resource_type IN ('guidance_report', 'stress_assessment', 'assessment_section')),
  resource_id uuid NOT NULL,
  recipient_type text NOT NULL CHECK (recipient_type IN ('psychologist_only', 'admin', 'staff', 'specific_staff', 'admin_and_staff', 'student')),
  recipient_user_id uuid REFERENCES auth.users(id),
  recipient_staff_id uuid,
  FOREIGN KEY (recipient_staff_id, institution_id) REFERENCES public.staff(id, institution_id),
  approved_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  shared_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.psychology_report_shares ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychology_report_shares FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_shares_lookup_idx ON public.psychology_report_shares(institution_id, student_id, resource_type, resource_id, is_active);
DROP TRIGGER IF EXISTS touch_psychology_report_shares ON public.psychology_report_shares;
CREATE TRIGGER touch_psychology_report_shares BEFORE UPDATE ON public.psychology_report_shares FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.psychology_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  psychologist_id uuid NOT NULL,
  FOREIGN KEY (psychologist_id, institution_id) REFERENCES public.psychologist_profiles(id, institution_id),
  student_id uuid NOT NULL,
  FOREIGN KEY (student_id, institution_id) REFERENCES public.students(id, institution_id),
  assessment_id uuid REFERENCES public.psychology_assessments(id),
  guidance_report_id uuid REFERENCES public.psychology_guidance_reports(id),
  parent_followup_id uuid REFERENCES public.psychology_followups(id),
  scheduled_date date NOT NULL,
  scheduled_time time,
  purpose text NOT NULL,
  progress_notes text,
  confidential_notes text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'rescheduled', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.psychology_followups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychology_followups FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_followups_lookup_idx ON public.psychology_followups(institution_id, psychologist_id, scheduled_date ASC);
DROP TRIGGER IF EXISTS touch_psychology_followups ON public.psychology_followups;
CREATE TRIGGER touch_psychology_followups BEFORE UPDATE ON public.psychology_followups FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.psychology_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  actor_user_id uuid REFERENCES auth.users(id),
  resource_type text NOT NULL,
  resource_id uuid NOT NULL,
  action text NOT NULL,
  event_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  event_timestamp timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.psychology_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychology_audit_logs FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_audit_inst_idx ON public.psychology_audit_logs(institution_id, event_timestamp DESC);

-- 6. Psychology Authorization Functions (SECURITY DEFINER, search_path='')
CREATE OR REPLACE FUNCTION public.actor_psychologist()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce((SELECT role = 'psychologist' FROM public.current_actor()), false)
    AND EXISTS (
      SELECT 1
      FROM public.psychologist_profiles pp
      WHERE pp.user_id = auth.uid()
        AND pp.institution_id = public.actor_institution()
        AND pp.account_status = 'active'
    );
$$;

CREATE OR REPLACE FUNCTION public.actor_psychologist_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN public.actor_psychologist() THEN (
      SELECT pp.id
      FROM public.psychologist_profiles pp
      WHERE pp.user_id = auth.uid()
        AND pp.institution_id = public.actor_institution()
        AND pp.account_status = 'active'
      LIMIT 1
    )
    ELSE NULL
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_psychologist_assigned_student(p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.students st
    LEFT JOIN public.batches b ON b.id = st.batch_id
    WHERE st.id = p_student_id
      AND st.institution_id = public.actor_institution()
      AND public.actor_psychologist_id() IS NOT NULL
      AND (
        EXISTS (
          SELECT 1 FROM public.psychologist_student_assignments psa
          WHERE psa.institution_id = st.institution_id
            AND psa.psychologist_id = public.actor_psychologist_id()
            AND psa.student_id = st.id
            AND psa.is_active
        )
        OR EXISTS (
          SELECT 1 FROM public.psychologist_scope_assignments psc
          WHERE psc.institution_id = st.institution_id
            AND psc.psychologist_id = public.actor_psychologist_id()
            AND psc.is_active
            AND (
              (psc.batch_id IS NOT NULL AND psc.batch_id = st.batch_id)
              OR (psc.class_id IS NOT NULL AND psc.batch_id IS NULL AND psc.class_id = b.class_id)
            )
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.staff_can_view_student(p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.actor_role() = 'staff'
    AND public.actor_staff() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.students st
      JOIN public.staff_assignments sa ON sa.institution_id = st.institution_id
      LEFT JOIN public.student_enrollments se ON se.student_id = st.id AND (se.ends_on IS NULL OR se.ends_on >= current_date)
      WHERE st.id = p_student_id
        AND st.institution_id = public.actor_institution()
        AND sa.staff_id = public.actor_staff()
        AND sa.active
        AND (sa.batch_id = st.batch_id OR sa.batch_id = se.batch_id)
    );
$$;

-- Scope student roster access strictly for psychologists while preserving existing teaching staff & admin access
CREATE OR REPLACE FUNCTION public.can_batch(target uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN public.actor_role() = 'psychologist' THEN (
      EXISTS (
        SELECT 1
        FROM public.batches b
        JOIN public.psychologist_scope_assignments psc ON psc.institution_id = b.institution_id
        WHERE b.id = target
          AND b.institution_id = public.actor_institution()
          AND psc.psychologist_id = public.actor_psychologist_id()
          AND psc.is_active
          AND (psc.batch_id = b.id OR (psc.batch_id IS NULL AND psc.class_id = b.class_id))
      )
      OR EXISTS (
        SELECT 1
        FROM public.students st
        JOIN public.psychologist_student_assignments psa ON psa.student_id = st.id AND psa.institution_id = st.institution_id
        WHERE st.batch_id = target
          AND st.institution_id = public.actor_institution()
          AND psa.psychologist_id = public.actor_psychologist_id()
          AND psa.is_active
      )
    )
    ELSE EXISTS (
      SELECT 1 FROM public.batches b
      WHERE b.id = target AND b.institution_id = public.actor_institution()
    )
  END;
$$;

DROP POLICY IF EXISTS read_students ON public.students;
CREATE POLICY read_students ON public.students FOR SELECT TO authenticated USING (
  institution_id = (SELECT public.actor_institution())
  AND (
    (SELECT public.actor_admin())
    OR (
      (SELECT public.actor_role()) = 'staff'
      AND (public.can_batch(batch_id) OR EXISTS (SELECT 1 FROM public.student_enrollments e WHERE e.student_id = students.id))
    )
    OR public.is_psychologist_assigned_student(students.id)
  )
);

-- Allow assigned psychologists to view authorised student profile photo
CREATE OR REPLACE FUNCTION public.record_file_path(p_type text, p_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  result text;
  site uuid := public.actor_institution();
BEGIN
  IF site IS NULL THEN RETURN NULL; END IF;
  CASE p_type
    WHEN 'student' THEN
      IF public.actor_admin() OR public.is_psychologist_assigned_student(p_id) THEN
        SELECT photo_path INTO result FROM public.students WHERE institution_id = site AND id = p_id;
      END IF;
    WHEN 'staff' THEN
      IF public.actor_admin() OR p_id = public.actor_staff() THEN
        SELECT photo_path INTO result FROM public.staff WHERE institution_id = site AND id = p_id;
      END IF;
    WHEN 'assignment' THEN
      SELECT attachment_path INTO result FROM public.assignments WHERE institution_id = site AND id = p_id AND public.can_teach(staff_assignment_id);
    WHEN 'institution' THEN
      IF public.actor_admin() THEN
        SELECT logo_path INTO result FROM public.institution_settings WHERE institution_id = site AND id = p_id;
      END IF;
    ELSE RETURN NULL;
  END CASE;
  RETURN result;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'psychologist_student_photo'
  ) THEN
    CREATE POLICY psychologist_student_photo ON storage.objects FOR SELECT TO authenticated USING (
      bucket_id = 'academic-files'
      AND (storage.foldername(name))[1] = (SELECT public.actor_institution())::text
      AND (storage.foldername(name))[2] = 'student'
      AND (storage.foldername(name))[3] ~ '^[0-9a-fA-F-]{36}$'
      AND public.is_psychologist_assigned_student(((storage.foldername(name))[3])::uuid)
    );
  END IF;
END $$;

-- Allow psychologists to update only their own staff phone/contact row if needed, and view staff roster safely for recipient picking
DROP POLICY IF EXISTS read_staff ON public.staff;
CREATE POLICY read_staff ON public.staff FOR SELECT TO authenticated USING (
  institution_id = (SELECT public.actor_institution())
  AND (
    (SELECT public.actor_admin())
    OR id = (SELECT public.actor_staff())
    OR ((SELECT public.actor_psychologist()) AND active)
  )
);

-- Also allow psychologist to read staff_assignments to know which teaching staff are assigned to each batch/student when sharing reports
DROP POLICY IF EXISTS read_staff_assignments ON public.staff_assignments;
CREATE POLICY read_staff_assignments ON public.staff_assignments FOR SELECT TO authenticated USING (
  institution_id = (SELECT public.actor_institution())
  AND (
    (SELECT public.actor_admin())
    OR (active AND staff_id = (SELECT public.actor_staff()))
    OR ((SELECT public.actor_psychologist()) AND active)
  )
);

-- Link invited psychologist helper (service_role only)
CREATE OR REPLACE FUNCTION public.link_invited_psychologist(
  p_institution uuid,
  p_staff uuid,
  p_user uuid,
  p_name text,
  p_qualification text DEFAULT NULL,
  p_designation text DEFAULT NULL,
  p_account_status text DEFAULT 'active',
  p_must_change_password boolean DEFAULT true
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_profile_id uuid;
  v_psych_id uuid;
BEGIN
  SELECT id INTO v_profile_id FROM public.profiles WHERE staff_id = p_staff AND institution_id = p_institution;
  IF v_profile_id IS NULL THEN
    INSERT INTO public.profiles(institution_id, staff_id, user_id, display_name, active, must_change_password)
    VALUES (p_institution, p_staff, p_user, p_name, p_account_status = 'active', p_must_change_password)
    RETURNING id INTO v_profile_id;
  ELSE
    UPDATE public.profiles
    SET user_id = COALESCE(p_user, user_id),
        display_name = p_name,
        active = (p_account_status = 'active'),
        must_change_password = p_must_change_password
    WHERE id = v_profile_id;
  END IF;

  INSERT INTO public.user_roles(institution_id, profile_id, role)
  VALUES (p_institution, v_profile_id, 'psychologist')
  ON CONFLICT (profile_id) DO UPDATE SET role = 'psychologist';

  INSERT INTO public.psychologist_profiles(institution_id, user_id, staff_id, qualification, designation, account_status)
  VALUES (p_institution, p_user, p_staff, p_qualification, p_designation, coalesce(p_account_status, 'active'))
  ON CONFLICT (institution_id, staff_id) DO UPDATE
    SET user_id = COALESCE(excluded.user_id, public.psychologist_profiles.user_id),
        qualification = excluded.qualification,
        designation = excluded.designation,
        account_status = excluded.account_status
  RETURNING id INTO v_psych_id;

  RETURN v_psych_id;
END $$;
REVOKE ALL ON FUNCTION public.link_invited_psychologist(uuid, uuid, uuid, text, text, text, text, boolean) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.link_invited_psychologist(uuid, uuid, uuid, text, text, text, text, boolean) TO service_role;

-- 7. Strict Deny-by-Default RLS Policies for All Psychology Tables
-- psychologist_profiles: Admin manages, Psychologist reads own
GRANT SELECT, INSERT, UPDATE ON public.psychologist_profiles TO authenticated;
DROP POLICY IF EXISTS read_psychologist_profiles ON public.psychologist_profiles;
CREATE POLICY read_psychologist_profiles ON public.psychologist_profiles FOR SELECT TO authenticated
  USING (institution_id = (SELECT public.actor_institution()) AND ((SELECT public.actor_admin()) OR user_id = auth.uid()));
DROP POLICY IF EXISTS insert_psychologist_profiles ON public.psychologist_profiles;
CREATE POLICY insert_psychologist_profiles ON public.psychologist_profiles FOR INSERT TO authenticated
  WITH CHECK (institution_id = (SELECT public.actor_institution()) AND (SELECT public.actor_admin()));
DROP POLICY IF EXISTS update_psychologist_profiles ON public.psychologist_profiles;
CREATE POLICY update_psychologist_profiles ON public.psychologist_profiles FOR UPDATE TO authenticated
  USING (institution_id = (SELECT public.actor_institution()) AND (SELECT public.actor_admin()))
  WITH CHECK (institution_id = (SELECT public.actor_institution()) AND (SELECT public.actor_admin()));

-- psychologist_scope_assignments & psychologist_student_assignments: Admin manages, Psychologist views own
GRANT SELECT, INSERT, UPDATE, DELETE ON public.psychologist_scope_assignments TO authenticated;
DROP POLICY IF EXISTS read_psych_scopes ON public.psychologist_scope_assignments;
CREATE POLICY read_psych_scopes ON public.psychologist_scope_assignments FOR SELECT TO authenticated
  USING (institution_id = (SELECT public.actor_institution()) AND ((SELECT public.actor_admin()) OR psychologist_id = (SELECT public.actor_psychologist_id())));
DROP POLICY IF EXISTS write_psych_scopes ON public.psychologist_scope_assignments;
CREATE POLICY write_psych_scopes ON public.psychologist_scope_assignments FOR ALL TO authenticated
  USING (institution_id = (SELECT public.actor_institution()) AND (SELECT public.actor_admin()))
  WITH CHECK (institution_id = (SELECT public.actor_institution()) AND (SELECT public.actor_admin()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.psychologist_student_assignments TO authenticated;
DROP POLICY IF EXISTS read_psych_student_assignments ON public.psychologist_student_assignments;
CREATE POLICY read_psych_student_assignments ON public.psychologist_student_assignments FOR SELECT TO authenticated
  USING (institution_id = (SELECT public.actor_institution()) AND ((SELECT public.actor_admin()) OR psychologist_id = (SELECT public.actor_psychologist_id())));
DROP POLICY IF EXISTS write_psych_student_assignments ON public.psychologist_student_assignments;
CREATE POLICY write_psych_student_assignments ON public.psychologist_student_assignments FOR ALL TO authenticated
  USING (institution_id = (SELECT public.actor_institution()) AND (SELECT public.actor_admin()))
  WITH CHECK (institution_id = (SELECT public.actor_institution()) AND (SELECT public.actor_admin()));

-- Confidential Psychological Tables: ONLY the owning active Psychologist for assigned students!
-- ZERO access for Admin or Teaching Staff.
GRANT SELECT, INSERT, UPDATE ON public.psychology_assessments TO authenticated;
DROP POLICY IF EXISTS psych_own_assessments ON public.psychology_assessments;
CREATE POLICY psych_own_assessments ON public.psychology_assessments FOR ALL TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  )
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  );

GRANT SELECT, INSERT, UPDATE ON public.psychology_assessment_sections TO authenticated;
DROP POLICY IF EXISTS psych_own_sections ON public.psychology_assessment_sections;
CREATE POLICY psych_own_sections ON public.psychology_assessment_sections FOR ALL TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND EXISTS (
      SELECT 1 FROM public.psychology_assessments a
      WHERE a.id = psychology_assessment_sections.assessment_id
        AND a.institution_id = psychology_assessment_sections.institution_id
        AND a.psychologist_id = (SELECT public.actor_psychologist_id())
        AND public.is_psychologist_assigned_student(a.student_id)
    )
  )
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND EXISTS (
      SELECT 1 FROM public.psychology_assessments a
      WHERE a.id = psychology_assessment_sections.assessment_id
        AND a.institution_id = psychology_assessment_sections.institution_id
        AND a.psychologist_id = (SELECT public.actor_psychologist_id())
        AND public.is_psychologist_assigned_student(a.student_id)
    )
  );

GRANT SELECT, INSERT, UPDATE ON public.psychology_monthly_ratings TO authenticated;
DROP POLICY IF EXISTS psych_own_ratings ON public.psychology_monthly_ratings;
CREATE POLICY psych_own_ratings ON public.psychology_monthly_ratings FOR ALL TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND EXISTS (
      SELECT 1 FROM public.psychology_assessments a
      WHERE a.id = psychology_monthly_ratings.assessment_id
        AND a.institution_id = psychology_monthly_ratings.institution_id
        AND a.psychologist_id = (SELECT public.actor_psychologist_id())
        AND public.is_psychologist_assigned_student(a.student_id)
    )
  )
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND EXISTS (
      SELECT 1 FROM public.psychology_assessments a
      WHERE a.id = psychology_monthly_ratings.assessment_id
        AND a.institution_id = psychology_monthly_ratings.institution_id
        AND a.psychologist_id = (SELECT public.actor_psychologist_id())
        AND public.is_psychologist_assigned_student(a.student_id)
    )
  );

-- Historical Stress Assessments: INSERT and SELECT only (never overwrite previous stress records!)
GRANT SELECT, INSERT ON public.student_stress_assessments TO authenticated;
DROP POLICY IF EXISTS psych_read_stress ON public.student_stress_assessments;
CREATE POLICY psych_read_stress ON public.student_stress_assessments FOR SELECT TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  );
DROP POLICY IF EXISTS psych_insert_stress ON public.student_stress_assessments;
CREATE POLICY psych_insert_stress ON public.student_stress_assessments FOR INSERT TO authenticated
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  );

GRANT SELECT, INSERT, UPDATE ON public.psychology_followups TO authenticated;
DROP POLICY IF EXISTS psych_own_followups ON public.psychology_followups;
CREATE POLICY psych_own_followups ON public.psychology_followups FOR ALL TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  )
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  );

GRANT SELECT, INSERT, UPDATE ON public.psychology_guidance_reports TO authenticated;
DROP POLICY IF EXISTS psych_own_guidance ON public.psychology_guidance_reports;
CREATE POLICY psych_own_guidance ON public.psychology_guidance_reports FOR ALL TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  )
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  );

GRANT SELECT, INSERT, UPDATE ON public.psychology_report_shares TO authenticated;
DROP POLICY IF EXISTS psych_own_shares ON public.psychology_report_shares;
CREATE POLICY psych_own_shares ON public.psychology_report_shares FOR ALL TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  )
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  );

GRANT SELECT, INSERT ON public.psychology_audit_logs TO authenticated;
DROP POLICY IF EXISTS psych_read_audit ON public.psychology_audit_logs;
CREATE POLICY psych_read_audit ON public.psychology_audit_logs FOR SELECT TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND (SELECT public.actor_psychologist())
    AND actor_user_id = auth.uid()
  );
DROP POLICY IF EXISTS psych_insert_audit ON public.psychology_audit_logs;
CREATE POLICY psych_insert_audit ON public.psychology_audit_logs FOR INSERT TO authenticated
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND (SELECT public.actor_psychologist())
    AND actor_user_id = auth.uid()
  );

-- 8. Scoped Recipient Read RPCs (Field-filtered & Revocation-safe)
-- Enforces active share, institution isolation, staff-to-student authorization, and field masking!
CREATE OR REPLACE FUNCTION public.read_shared_guidance_reports(p_student_id uuid DEFAULT NULL)
RETURNS TABLE(
  id uuid,
  student_id uuid,
  psychologist_id uuid,
  psychologist_name text,
  psychologist_designation text,
  report_title text,
  report_date date,
  next_review_date date,
  status text,
  shared_at timestamptz,
  updated_at timestamptz,
  recipient_type text,
  approved_fields jsonb,
  approved_content jsonb,
  shared_stress_level smallint,
  share_stress_trend boolean,
  share_with_student boolean,
  student_approved_content jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT DISTINCT ON (gr.id)
    gr.id,
    gr.student_id,
    gr.psychologist_id,
    stf.name AS psychologist_name,
    pp.designation AS psychologist_designation,
    gr.report_title,
    gr.report_date,
    gr.next_review_date,
    gr.status,
    prs.shared_at,
    gr.updated_at,
    prs.recipient_type,
    prs.approved_fields,
    jsonb_strip_nulls(jsonb_build_object(
      'guidance_summary', CASE WHEN coalesce((prs.approved_fields->>'include_guidance_summary')::boolean, true) THEN gr.approved_report_content->'guidance_summary' ELSE NULL END,
      'selected_sections', CASE WHEN jsonb_typeof(prs.approved_fields->'section_keys') = 'array' THEN gr.approved_report_content->'selected_sections' ELSE gr.approved_report_content->'selected_sections' END,
      'selected_observations', CASE WHEN coalesce((prs.approved_fields->>'include_observations')::boolean, true) THEN gr.approved_report_content->'selected_observations' ELSE NULL END,
      'manual_notes', CASE WHEN coalesce((prs.approved_fields->>'include_manual_notes')::boolean, false) THEN gr.approved_report_content->'manual_notes' ELSE NULL END,
      'monthly_ratings', CASE WHEN coalesce((prs.approved_fields->>'include_monthly_ratings')::boolean, false) THEN gr.approved_report_content->'monthly_ratings' ELSE NULL END,
      'recommended_academic_support', CASE WHEN coalesce((prs.approved_fields->>'include_academic_support')::boolean, true) THEN gr.approved_report_content->'recommended_academic_support' ELSE NULL END,
      'recommended_emotional_support', CASE WHEN coalesce((prs.approved_fields->>'include_emotional_support')::boolean, true) THEN gr.approved_report_content->'recommended_emotional_support' ELSE NULL END,
      'recommended_classroom_adjustments', CASE WHEN coalesce((prs.approved_fields->>'include_classroom_adjustments')::boolean, true) THEN gr.approved_report_content->'recommended_classroom_adjustments' ELSE NULL END,
      'teacher_action_points', CASE WHEN coalesce((prs.approved_fields->>'include_teacher_actions')::boolean, true) THEN gr.approved_report_content->'teacher_action_points' ELSE NULL END,
      'followup_instructions', CASE WHEN coalesce((prs.approved_fields->>'include_followup_instructions')::boolean, true) THEN gr.approved_report_content->'followup_instructions' ELSE NULL END
    )) AS approved_content,
    CASE
      WHEN gr.share_stress_level AND coalesce((prs.approved_fields->>'include_stress_level')::boolean, false) THEN gr.shared_stress_level
      ELSE NULL
    END AS shared_stress_level,
    (gr.share_stress_trend AND coalesce((prs.approved_fields->>'include_stress_trend')::boolean, false)) AS share_stress_trend,
    (gr.share_with_student AND (prs.recipient_type = 'student' OR coalesce((prs.approved_fields->>'share_with_student')::boolean, false))) AS share_with_student,
    CASE
      WHEN gr.share_with_student AND coalesce((prs.approved_fields->>'share_with_student')::boolean, false) THEN gr.student_approved_content
      ELSE NULL
    END AS student_approved_content
  FROM public.psychology_guidance_reports gr
  JOIN public.psychology_report_shares prs
    ON prs.resource_id = gr.id
   AND prs.resource_type = 'guidance_report'
   AND prs.institution_id = gr.institution_id
  JOIN public.psychologist_profiles pp ON pp.id = gr.psychologist_id
  JOIN public.staff stf ON stf.id = pp.staff_id
  WHERE gr.institution_id = public.actor_institution()
    AND (p_student_id IS NULL OR gr.student_id = p_student_id)
    AND gr.status IN ('published', 'updated')
    AND prs.is_active
    AND prs.revoked_at IS NULL
    AND prs.recipient_type <> 'psychologist_only'
    AND (
      (
        public.actor_admin()
        AND prs.recipient_type IN ('admin', 'admin_and_staff')
      )
      OR (
        public.actor_role() = 'staff'
        AND public.staff_can_view_student(gr.student_id)
        AND (
          prs.recipient_type IN ('staff', 'admin_and_staff')
          OR (prs.recipient_type = 'specific_staff' AND (prs.recipient_staff_id = public.actor_staff() OR prs.recipient_user_id = auth.uid()))
        )
      )
    )
  ORDER BY gr.id, prs.shared_at DESC;
$$;
REVOKE ALL ON FUNCTION public.read_shared_guidance_reports(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.read_shared_guidance_reports(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.read_shared_student_stress(p_student_id uuid)
RETURNS TABLE(
  has_shared_stress boolean,
  stress_level smallint,
  assessment_date date,
  updated_at timestamptz,
  guidance_summary text,
  trend jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_inst uuid := public.actor_institution();
  v_role text := public.actor_role();
  v_share public.psychology_report_shares;
  v_stress public.student_stress_assessments;
  v_guidance public.psychology_guidance_reports;
  v_trend jsonb := NULL;
  v_include_trend boolean := false;
  v_include_guidance boolean := false;
BEGIN
  IF v_inst IS NULL OR p_student_id IS NULL THEN
    RETURN;
  END IF;

  IF v_role = 'staff' AND NOT public.staff_can_view_student(p_student_id) THEN
    RETURN QUERY SELECT false, NULL::smallint, NULL::date, NULL::timestamptz, NULL::text, NULL::jsonb;
    RETURN;
  END IF;

  IF v_role NOT IN ('admin', 'staff') THEN
    RETURN QUERY SELECT false, NULL::smallint, NULL::date, NULL::timestamptz, NULL::text, NULL::jsonb;
    RETURN;
  END IF;

  -- Check direct stress_assessment share first, then guidance_report with share_stress_level
  SELECT * INTO v_share
  FROM public.psychology_report_shares prs
  WHERE prs.institution_id = v_inst
    AND prs.student_id = p_student_id
    AND prs.is_active
    AND prs.revoked_at IS NULL
    AND prs.recipient_type <> 'psychologist_only'
    AND (
      (v_role = 'admin' AND prs.recipient_type IN ('admin', 'admin_and_staff'))
      OR (
        v_role = 'staff'
        AND (
          prs.recipient_type IN ('staff', 'admin_and_staff')
          OR (prs.recipient_type = 'specific_staff' AND (prs.recipient_staff_id = public.actor_staff() OR prs.recipient_user_id = auth.uid()))
        )
      )
    )
    AND (
      prs.resource_type = 'stress_assessment'
      OR (prs.resource_type = 'guidance_report' AND coalesce((prs.approved_fields->>'include_stress_level')::boolean, false))
    )
  ORDER BY prs.shared_at DESC
  LIMIT 1;

  IF v_share.id IS NULL THEN
    RETURN QUERY SELECT false, NULL::smallint, NULL::date, NULL::timestamptz, NULL::text, NULL::jsonb;
    RETURN;
  END IF;

  IF v_share.resource_type = 'stress_assessment' THEN
    SELECT * INTO v_stress
    FROM public.student_stress_assessments ssa
    WHERE ssa.id = v_share.resource_id
      AND ssa.institution_id = v_inst
      AND ssa.student_id = p_student_id;

    IF v_stress.id IS NULL OR v_stress.stress_level IS NULL THEN
      RETURN QUERY SELECT false, NULL::smallint, NULL::date, NULL::timestamptz, NULL::text, NULL::jsonb;
      RETURN;
    END IF;

    v_include_trend := coalesce((v_share.approved_fields->>'include_stress_trend')::boolean, false);
    IF v_include_trend THEN
      SELECT jsonb_agg(jsonb_build_object('assessment_date', x.assessment_date, 'stress_level', x.stress_level) ORDER BY x.assessment_date ASC, x.created_at ASC)
      INTO v_trend
      FROM (
        SELECT ssa.assessment_date, ssa.stress_level, ssa.created_at
        FROM public.student_stress_assessments ssa
        WHERE ssa.institution_id = v_inst
          AND ssa.student_id = p_student_id
          AND ssa.stress_level IS NOT NULL
          AND ssa.created_at <= v_stress.created_at
        ORDER BY ssa.assessment_date DESC, ssa.created_at DESC
        LIMIT 12
      ) x;
    END IF;

    RETURN QUERY SELECT true, v_stress.stress_level, v_stress.assessment_date, v_share.updated_at, NULL::text, v_trend;
    RETURN;
  END IF;

  -- Guidance report stress share
  SELECT * INTO v_guidance
  FROM public.psychology_guidance_reports gr
  WHERE gr.id = v_share.resource_id
    AND gr.institution_id = v_inst
    AND gr.student_id = p_student_id
    AND gr.status IN ('published', 'updated')
    AND gr.share_stress_level;

  IF v_guidance.id IS NULL OR v_guidance.shared_stress_level IS NULL THEN
    RETURN QUERY SELECT false, NULL::smallint, NULL::date, NULL::timestamptz, NULL::text, NULL::jsonb;
    RETURN;
  END IF;

  v_include_guidance := coalesce((v_share.approved_fields->>'include_guidance_summary')::boolean, true);
  v_include_trend := v_guidance.share_stress_trend AND coalesce((v_share.approved_fields->>'include_stress_trend')::boolean, false);

  IF v_include_trend THEN
    SELECT jsonb_agg(jsonb_build_object('assessment_date', x.assessment_date, 'stress_level', x.stress_level) ORDER BY x.assessment_date ASC, x.created_at ASC)
    INTO v_trend
    FROM (
      SELECT ssa.assessment_date, ssa.stress_level, ssa.created_at
      FROM public.student_stress_assessments ssa
      WHERE ssa.institution_id = v_inst
        AND ssa.student_id = p_student_id
        AND ssa.stress_level IS NOT NULL
      ORDER BY ssa.assessment_date DESC, ssa.created_at DESC
      LIMIT 12
    ) x;
  END IF;

  RETURN QUERY SELECT
    true,
    v_guidance.shared_stress_level,
    v_guidance.report_date,
    v_guidance.updated_at,
    CASE WHEN v_include_guidance THEN v_guidance.approved_report_content->>'guidance_summary' ELSE NULL END,
    v_trend;
END $$;
REVOKE ALL ON FUNCTION public.read_shared_student_stress(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.read_shared_student_stress(uuid) TO authenticated;

-- Separate Student-Approved Guidance RPC (requires explicit share_with_student approval, never leaked via admin/staff share)
CREATE OR REPLACE FUNCTION public.read_student_approved_guidance(p_student_id uuid)
RETURNS TABLE(
  id uuid,
  student_id uuid,
  report_title text,
  report_date date,
  next_review_date date,
  psychologist_name text,
  psychologist_designation text,
  student_approved_content jsonb,
  shared_stress_level smallint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    gr.id,
    gr.student_id,
    gr.report_title,
    gr.report_date,
    gr.next_review_date,
    stf.name AS psychologist_name,
    pp.designation AS psychologist_designation,
    gr.student_approved_content,
    CASE
      WHEN EXISTS (
        SELECT 1 FROM public.psychology_report_shares s
        WHERE s.resource_id = gr.id
          AND s.resource_type = 'guidance_report'
          AND s.recipient_type = 'student'
          AND s.is_active
          AND s.revoked_at IS NULL
          AND coalesce((s.approved_fields->>'include_stress_level')::boolean, false)
      ) AND gr.share_stress_level THEN gr.shared_stress_level
      ELSE NULL
    END AS shared_stress_level
  FROM public.psychology_guidance_reports gr
  JOIN public.psychologist_profiles pp ON pp.id = gr.psychologist_id
  JOIN public.staff stf ON stf.id = pp.staff_id
  WHERE gr.institution_id = public.actor_institution()
    AND gr.student_id = p_student_id
    AND gr.status IN ('published', 'updated')
    AND gr.share_with_student = true
    AND (
      public.actor_admin()
      OR public.actor_psychologist_id() = gr.psychologist_id
      OR public.staff_can_view_student(gr.student_id)
    )
    AND EXISTS (
      SELECT 1 FROM public.psychology_report_shares prs
      WHERE prs.resource_id = gr.id
        AND prs.resource_type = 'guidance_report'
        AND prs.recipient_type = 'student'
        AND prs.is_active
        AND prs.revoked_at IS NULL
    )
  ORDER BY gr.report_date DESC, gr.updated_at DESC;
$$;
REVOKE ALL ON FUNCTION public.read_student_approved_guidance(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.read_student_approved_guidance(uuid) TO authenticated;

-- 9. Automatic non-confidential audit trail trigger for psychology records
CREATE OR REPLACE FUNCTION public.write_psychology_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.psychology_audit_logs(institution_id, actor_user_id, resource_type, resource_id, action, event_metadata)
  VALUES (
    new.institution_id,
    auth.uid(),
    tg_table_name,
    new.id,
    lower(tg_op),
    jsonb_strip_nulls(jsonb_build_object(
      'status', to_jsonb(new)->'status',
      'recipient_type', to_jsonb(new)->'recipient_type',
      'is_active', to_jsonb(new)->'is_active',
      'revoked_at', to_jsonb(new)->'revoked_at'
    ))
  );
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.write_psychology_audit() FROM public;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'psychology_assessments',
    'student_stress_assessments',
    'psychology_guidance_reports',
    'psychology_report_shares',
    'psychology_followups'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS psych_audit_row ON public.%I', t);
    EXECUTE format('CREATE TRIGGER psych_audit_row AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.write_psychology_audit()', t);
  END LOOP;
END $$;

-- 10. Explicitly block AI agent DB role (scm_service) from accessing ANY confidential psychology table
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'scm_service') THEN
    REVOKE ALL ON
      public.psychologist_profiles,
      public.psychologist_scope_assignments,
      public.psychologist_student_assignments,
      public.psychology_assessments,
      public.psychology_assessment_sections,
      public.psychology_monthly_ratings,
      public.student_stress_assessments,
      public.psychology_guidance_reports,
      public.psychology_report_shares,
      public.psychology_followups,
      public.psychology_audit_logs
    FROM scm_service;
  END IF;
END $$;

GRANT ALL ON
  public.psychologist_profiles,
  public.psychologist_scope_assignments,
  public.psychologist_student_assignments,
  public.psychology_assessments,
  public.psychology_assessment_sections,
  public.psychology_monthly_ratings,
  public.student_stress_assessments,
  public.psychology_guidance_reports,
  public.psychology_report_shares,
  public.psychology_followups,
  public.psychology_audit_logs
TO service_role;

COMMIT;

