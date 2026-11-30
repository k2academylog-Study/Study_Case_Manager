-- Supabase Security & RLS Verification Script for Psychologist Portal
-- Run inside a transaction against a seeded staging/local Postgres database and rolls back cleanly.

BEGIN;

INSERT INTO auth.users(id) VALUES
  ('90000000-0000-4000-8000-000000000001'), -- Admin
  ('90000000-0000-4000-8000-000000000002'), -- Teaching Staff A (assigned to Batch A)
  ('90000000-0000-4000-8000-000000000003'), -- Psychologist
  ('90000000-0000-4000-8000-000000000004')  -- Teaching Staff B (unassigned to Student 1)
ON CONFLICT DO NOTHING;

INSERT INTO public.institutions(id, name) VALUES
  ('91000000-0000-4000-8000-000000000001', 'Security Test Academy'),
  ('91000000-0000-4000-8000-000000000099', 'Other Academy')
ON CONFLICT DO NOTHING;

INSERT INTO public.staff(id, institution_id, name, email, active) VALUES
  ('92000000-0000-4000-8000-000000000002', '91000000-0000-4000-8000-000000000001', 'Teacher A', 'ta@sec.test', true),
  ('92000000-0000-4000-8000-000000000003', '91000000-0000-4000-8000-000000000001', 'Psych One', 'psych@sec.test', true),
  ('92000000-0000-4000-8000-000000000004', '91000000-0000-4000-8000-000000000001', 'Teacher B', 'tb@sec.test', true);

INSERT INTO public.profiles(id, institution_id, user_id, staff_id, display_name, active, must_change_password) VALUES
  ('93000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000001', NULL, 'Admin Sec', true, false),
  ('93000000-0000-4000-8000-000000000002', '91000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002', '92000000-0000-4000-8000-000000000002', 'Teacher A', true, false),
  ('93000000-0000-4000-8000-000000000003', '91000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000003', '92000000-0000-4000-8000-000000000003', 'Psych One', true, true),
  ('93000000-0000-4000-8000-000000000004', '91000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000004', '92000000-0000-4000-8000-000000000004', 'Teacher B', true, false);

INSERT INTO public.user_roles(institution_id, profile_id, role) VALUES
  ('91000000-0000-4000-8000-000000000001', '93000000-0000-4000-8000-000000000001', 'admin'),
  ('91000000-0000-4000-8000-000000000001', '93000000-0000-4000-8000-000000000002', 'staff'),
  ('91000000-0000-4000-8000-000000000001', '93000000-0000-4000-8000-000000000003', 'psychologist'),
  ('91000000-0000-4000-8000-000000000001', '93000000-0000-4000-8000-000000000004', 'staff');

SET LOCAL ROLE authenticated;

-- 1. As Admin: setup classes/batches/students & psychologist profile + assignments
SELECT set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000001', true);

DO $$
DECLARE
  inst constant uuid := '91000000-0000-4000-8000-000000000001';
  ay uuid; cls uuid; b_assigned uuid; b_other uuid; sub uuid;
  s_assigned uuid; s_unassigned uuid; psych_id uuid;
  assess_id uuid; sec_id uuid; stress_id uuid; gr_id uuid;
BEGIN
  INSERT INTO public.academic_years(institution_id, name, starts_on, ends_on)
    VALUES (inst, '2026-27', '2026-04-01', '2027-03-31') RETURNING id INTO ay;
  INSERT INTO public.classes(institution_id, name) VALUES (inst, 'Class 10') RETURNING id INTO cls;
  INSERT INTO public.batches(institution_id, class_id, academic_year_id, name) VALUES (inst, cls, ay, 'Batch A') RETURNING id INTO b_assigned;
  INSERT INTO public.batches(institution_id, class_id, academic_year_id, name) VALUES (inst, cls, ay, 'Batch B') RETURNING id INTO b_other;
  INSERT INTO public.subjects(institution_id, name) VALUES (inst, 'Physics') RETURNING id INTO sub;

  INSERT INTO public.staff_assignments(institution_id, batch_id, staff_id, subject_id, active)
    VALUES (inst, b_assigned, '92000000-0000-4000-8000-000000000002', sub, true);
  INSERT INTO public.staff_assignments(institution_id, batch_id, staff_id, subject_id, active)
    VALUES (inst, b_other, '92000000-0000-4000-8000-000000000004', sub, true);

  s_assigned := public.save_student_profile(gen_random_uuid(), jsonb_build_object('batch_id', b_assigned, 'name', 'Assigned Student', 'admission_number', 'SEC-01'), true);
  s_unassigned := public.save_student_profile(gen_random_uuid(), jsonb_build_object('batch_id', b_other, 'name', 'Unassigned Student', 'admission_number', 'SEC-02'), true);

  INSERT INTO public.psychologist_profiles(institution_id, user_id, staff_id, qualification, designation, account_status)
    VALUES (inst, '90000000-0000-4000-8000-000000000003', '92000000-0000-4000-8000-000000000003', 'M.Sc Psychology', 'School Psychologist', 'active')
    RETURNING id INTO psych_id;

  INSERT INTO public.psychologist_student_assignments(institution_id, psychologist_id, student_id, is_active)
    VALUES (inst, psych_id, s_assigned, true);

  -- Admin must NOT inherit psychologist role or write private assessments
  IF public.actor_psychologist() THEN RAISE EXCEPTION 'Admin wrongly treated as psychologist'; END IF;

  -- Switch to Psychologist
  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000003', true);
  IF NOT public.actor_psychologist() OR public.actor_permission('record_sessions') THEN
    RAISE EXCEPTION 'Psychologist role isolation failed';
  END IF;
  IF (SELECT count(*) FROM public.students) <> 1 THEN
    RAISE EXCEPTION 'Psychologist saw unassigned students';
  END IF;

  -- Psychologist creates assessment + section + stress + private guidance
  INSERT INTO public.psychology_assessments(institution_id, psychologist_id, student_id, assessment_date, assessment_month, status, overall_monthly_rating)
    VALUES (inst, psych_id, s_assigned, '2026-11-30', '2026-11', 'completed', 4) RETURNING id INTO assess_id;
  INSERT INTO public.psychology_assessment_sections(institution_id, assessment_id, section_key, selected_observations, manual_notes, is_completed)
    VALUES (inst, assess_id, 'emotional_wellbeing', array['Confidence and self-belief'], 'Strictly private manual note.', true) RETURNING id INTO sec_id;
  INSERT INTO public.student_stress_assessments(institution_id, student_id, psychologist_id, stress_level, assessment_date, confidential_notes)
    VALUES (inst, s_assigned, psych_id, 4, '2026-11-30', 'Strictly private stress note.') RETURNING id INTO stress_id;
  INSERT INTO public.psychology_guidance_reports(institution_id, psychologist_id, student_id, assessment_id, report_title, report_date, approved_report_content, shared_stress_level, share_stress_level, share_with_student, status)
    VALUES (
      inst, psych_id, s_assigned, assess_id, 'Support Plan', '2026-11-30',
      jsonb_build_object('guidance_summary', 'Visible summary', 'manual_notes', jsonb_build_object('emotional_wellbeing', 'Strictly private manual note.')),
      4, true, false, 'published'
    ) RETURNING id INTO gr_id;

  -- Switch to Admin: verify ZERO access to private tables and unshared guidance
  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000001', true);
  IF (SELECT count(*) FROM public.psychology_assessments) <> 0
    OR (SELECT count(*) FROM public.psychology_assessment_sections) <> 0
    OR (SELECT count(*) FROM public.student_stress_assessments) <> 0
    OR (SELECT count(*) FROM public.psychology_guidance_reports) <> 0
    OR (SELECT count(*) FROM public.read_shared_guidance_reports(s_assigned)) <> 0
    OR EXISTS (SELECT 1 FROM public.read_shared_student_stress(s_assigned) WHERE has_shared_stress) THEN
    RAISE EXCEPTION 'Admin leaked unshared private psychological records';
  END IF;

  -- Psychologist shares with Admin ONLY (manual notes excluded!)
  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000003', true);
  INSERT INTO public.psychology_report_shares(institution_id, psychologist_id, student_id, resource_type, resource_id, recipient_type, approved_fields, is_active)
    VALUES (
      inst, psych_id, s_assigned, 'guidance_report', gr_id, 'admin',
      jsonb_build_object('include_manual_notes', false, 'include_guidance_summary', true, 'include_stress_level', true),
      true
    );

  -- Verify Admin sees guidance WITHOUT manual_notes
  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000001', true);
  IF (SELECT count(*) FROM public.read_shared_guidance_reports(s_assigned)) <> 1 THEN
    RAISE EXCEPTION 'Admin failed to see shared guidance report';
  END IF;
  IF (SELECT approved_content->'manual_notes' FROM public.read_shared_guidance_reports(s_assigned) LIMIT 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Manual notes leaked when include_manual_notes was false';
  END IF;

  -- Teaching Staff A (and B) must NOT see Admin-only share!
  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000002', true);
  IF (SELECT count(*) FROM public.read_shared_guidance_reports(s_assigned)) <> 0
    OR EXISTS (SELECT 1 FROM public.read_shared_student_stress(s_assigned) WHERE has_shared_stress) THEN
    RAISE EXCEPTION 'Teaching staff saw Admin-only report';
  END IF;

  -- Student-facing guidance must still be empty because share_with_student is false
  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000001', true);
  IF (SELECT count(*) FROM public.read_student_approved_guidance(s_assigned)) <> 0 THEN
    RAISE EXCEPTION 'Student-facing guidance leaked without Share with Student approval';
  END IF;

  -- Revoke share -> Admin loses access immediately
  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000003', true);
  UPDATE public.psychology_report_shares SET is_active = false, revoked_at = now() WHERE resource_id = gr_id;
  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000001', true);
  IF (SELECT count(*) FROM public.read_shared_guidance_reports(s_assigned)) <> 0 THEN
    RAISE EXCEPTION 'Revoked report remained accessible';
  END IF;
END $$;

ROLLBACK;
