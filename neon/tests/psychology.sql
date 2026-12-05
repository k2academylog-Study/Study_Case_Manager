-- Supabase Security & RLS Verification Script for Psychologist Portal
-- Run inside a transaction against a seeded staging/local Postgres database and rolls back cleanly.

BEGIN;

INSERT INTO auth.users(id) VALUES
  ('90000000-0000-4000-8000-000000000001'), -- Admin
  ('90000000-0000-4000-8000-000000000002'), -- Teaching Staff A (assigned to Batch A)
  ('90000000-0000-4000-8000-000000000003'), -- Psychologist
  ('90000000-0000-4000-8000-000000000004'), -- Teaching Staff B (unassigned to Student 1)
  ('90000000-0000-4000-8000-000000000005')  -- Second psychologist
ON CONFLICT DO NOTHING;

INSERT INTO public.institutions(id, name) VALUES
  ('91000000-0000-4000-8000-000000000001', 'Security Test Academy'),
  ('91000000-0000-4000-8000-000000000099', 'Other Academy')
ON CONFLICT DO NOTHING;

INSERT INTO public.staff(id, institution_id, name, email, active) VALUES
  ('92000000-0000-4000-8000-000000000002', '91000000-0000-4000-8000-000000000001', 'Teacher A', 'ta@sec.test', true),
  ('92000000-0000-4000-8000-000000000003', '91000000-0000-4000-8000-000000000001', 'Psych One', 'psych@sec.test', true),
  ('92000000-0000-4000-8000-000000000004', '91000000-0000-4000-8000-000000000001', 'Teacher B', 'tb@sec.test', true),
  ('92000000-0000-4000-8000-000000000005', '91000000-0000-4000-8000-000000000001', 'Psych Two', 'psych2@sec.test', true);

INSERT INTO public.profiles(id, institution_id, user_id, staff_id, display_name, active, must_change_password) VALUES
  ('93000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000001', NULL, 'Admin Sec', true, false),
  ('93000000-0000-4000-8000-000000000002', '91000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000002', '92000000-0000-4000-8000-000000000002', 'Teacher A', true, false),
  ('93000000-0000-4000-8000-000000000003', '91000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000003', '92000000-0000-4000-8000-000000000003', 'Psych One', true, true),
  ('93000000-0000-4000-8000-000000000004', '91000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000004', '92000000-0000-4000-8000-000000000004', 'Teacher B', true, false),
  ('93000000-0000-4000-8000-000000000005', '91000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000005', '92000000-0000-4000-8000-000000000005', 'Psych Two', true, false);

INSERT INTO public.user_roles(institution_id, profile_id, role) VALUES
  ('91000000-0000-4000-8000-000000000001', '93000000-0000-4000-8000-000000000001', 'admin'),
  ('91000000-0000-4000-8000-000000000001', '93000000-0000-4000-8000-000000000002', 'staff'),
  ('91000000-0000-4000-8000-000000000001', '93000000-0000-4000-8000-000000000003', 'psychologist'),
  ('91000000-0000-4000-8000-000000000001', '93000000-0000-4000-8000-000000000004', 'staff'),
  ('91000000-0000-4000-8000-000000000001', '93000000-0000-4000-8000-000000000005', 'psychologist');

SET LOCAL ROLE authenticated;

-- 1. As Admin: setup classes/batches/students & psychologist profile + assignments
SELECT set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000001', true);

DO $$
DECLARE
  inst constant uuid := '91000000-0000-4000-8000-000000000001';
  ay uuid; cls uuid; b_assigned uuid; b_other uuid; sub uuid;
  s_assigned uuid; s_unassigned uuid; psych_id uuid; other_psych_id uuid;
  assess_id uuid; sec_id uuid; stress_id uuid; gr_id uuid;
  second_report_id uuid := gen_random_uuid();
  teacher_a constant uuid := '92000000-0000-4000-8000-000000000002';
  projection jsonb;
  report_input jsonb;
  grants jsonb;
  expected_trend constant jsonb := '[{"assessment_date":"2026-10-01","stress_level":2},{"assessment_date":"2026-11-30","stress_level":4}]';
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
  INSERT INTO public.psychologist_profiles(institution_id, user_id, staff_id, qualification, designation, account_status)
    VALUES (inst, '90000000-0000-4000-8000-000000000005', '92000000-0000-4000-8000-000000000005', 'M.Sc Psychology', 'School Psychologist', 'active')
    RETURNING id INTO other_psych_id;
  INSERT INTO public.psychologist_student_assignments(institution_id, psychologist_id, student_id, is_active)
    VALUES (inst, other_psych_id, s_assigned, true);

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
  INSERT INTO public.psychology_monthly_ratings(institution_id, assessment_id, assessment_area, rating)
    VALUES (inst, assess_id, 'learning_attitude', 4);
  INSERT INTO public.psychology_monthly_ratings(institution_id, assessment_id, assessment_area, rating)
    VALUES (inst, assess_id, 'learning_attitude', 3)
    ON CONFLICT (assessment_id, assessment_area) DO UPDATE SET rating = EXCLUDED.rating;
  IF (SELECT rating FROM public.psychology_monthly_ratings WHERE assessment_id = assess_id AND assessment_area = 'learning_attitude')
      IS DISTINCT FROM 3::smallint THEN
    RAISE EXCEPTION 'An existing monthly rating could not be revised';
  END IF;
  INSERT INTO public.student_stress_assessments(institution_id, student_id, psychologist_id, stress_level, assessment_date, confidential_notes, created_at)
    VALUES (inst, s_assigned, psych_id, 4, '2026-11-30', 'Strictly private stress note.', '2026-11-30 09:00:00+00') RETURNING id INTO stress_id;
  INSERT INTO public.psychology_guidance_reports(institution_id, psychologist_id, student_id, assessment_id, report_title, report_date, approved_report_content, shared_stress_level, share_stress_level, share_with_student, status)
    VALUES (
      inst, psych_id, s_assigned, assess_id, 'Support Plan', '2026-11-30',
      jsonb_build_object(
        'guidance_summary', 'Visible summary',
        'selected_observations', '{"emotional_wellbeing":["Private observation"]}'::jsonb,
        'manual_notes', '{"emotional_wellbeing":"Strictly private manual note."}'::jsonb
      ),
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
  SELECT approved_content INTO projection FROM public.read_shared_guidance_reports(s_assigned);
  IF projection->'manual_notes' <> '{}'::jsonb OR projection->'selected_observations' <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Legacy report exposed sections without explicit section permissions';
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

  INSERT INTO public.psychologist_student_assignments(institution_id, psychologist_id, student_id, is_active)
    VALUES (inst, psych_id, s_unassigned, true);
  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000003', true);

  report_input := jsonb_build_object(
    'id', gr_id, 'student_id', s_assigned, 'assessment_id', assess_id,
    'report_title', 'Section permissions test', 'report_date', '2026-11-30', 'status', 'published',
    'share_stress_level', false, 'share_stress_trend', false, 'share_with_student', false,
    'approved_report_content', '{
      "guidance_summary":"Private written guidance",
      "selected_observations":{"academic_psychology":["Admin observation"],"attention_concentration":["Staff observation"],"learning_attitude":["Private observation"]},
      "manual_notes":{"academic_psychology":"Private academic note","attention_concentration":"Approved staff note","learning_attitude":"Private note"},
      "monthly_ratings":{"learning_attitude":4}
    }'::jsonb,
    'section_permissions', jsonb_build_object(
      'academic_psychology', '{"audience":"admin","include_observations":true,"include_notes":false}'::jsonb,
      'monthly_assessment', '{"audience":"admin_and_staff","include_observations":true}'::jsonb,
      'attention_concentration', jsonb_build_object(
        'audience', 'specific_staff', 'staff_ids', jsonb_build_array(teacher_a),
        'include_observations', false, 'include_notes', true
      )
    )
  );
  grants := jsonb_build_array(
    '{"recipient_type":"admin","approved_fields":{"section_keys":["academic_psychology"],"guidance_content":false}}'::jsonb,
    '{"recipient_type":"admin_and_staff","approved_fields":{"section_keys":["monthly_assessment"],"guidance_content":false}}'::jsonb,
    jsonb_build_object('recipient_type', 'specific_staff', 'recipient_staff_id', teacher_a,
      'approved_fields', '{"section_keys":["attention_concentration"],"guidance_content":false}'::jsonb)
  );
  PERFORM public.save_psychology_guidance(report_input, grants);
  IF (SELECT approved_report_content->'manual_notes'->>'learning_attitude' FROM public.psychology_guidance_reports WHERE id = gr_id)
      IS DISTINCT FROM 'Private note' THEN
    RAISE EXCEPTION 'Psychologist lost private notes';
  END IF;
  BEGIN
    PERFORM public.save_psychology_guidance(
      report_input || '{"report_title":"Replacement that must roll back"}'::jsonb,
      '[{"recipient_type":"specific_staff","recipient_staff_id":"90000000-0000-4000-8000-000000000001","approved_fields":{}}]'::jsonb
    );
    RAISE EXCEPTION 'Accepted an invalid staff grant';
  EXCEPTION WHEN foreign_key_violation THEN
    IF (SELECT report_title FROM public.psychology_guidance_reports WHERE id = gr_id)
        IS DISTINCT FROM 'Section permissions test' THEN
      RAISE EXCEPTION 'A failed share update changed the saved report';
    END IF;
  END;

  PERFORM public.save_psychology_guidance(
    report_input || jsonb_build_object(
      'id', second_report_id, 'student_id', s_unassigned, 'assessment_id', NULL,
      'section_permissions', '{
        "attention_concentration":{"audience":"admin","include_observations":true},
        "social_behaviour":{"audience":"admin","include_observations":true}
      }'::jsonb
    ),
    '[{"recipient_type":"admin","approved_fields":{"section_keys":["attention_concentration","social_behaviour"],"guidance_content":false}}]'::jsonb
  );

  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000001', true);
  SELECT approved_content INTO projection FROM public.read_shared_guidance_reports(s_assigned);
  IF projection->'selected_sections' IS DISTINCT FROM '["academic_psychology","monthly_assessment"]'::jsonb
    OR projection->'selected_observations' IS DISTINCT FROM '{"academic_psychology":["Admin observation"]}'::jsonb
    OR projection->'manual_notes' IS DISTINCT FROM '{}'::jsonb
    OR projection->'monthly_ratings' IS DISTINCT FROM '{"learning_attitude":4}'::jsonb
    OR projection ? 'guidance_summary' THEN
    RAISE EXCEPTION 'Admin did not receive only sections 6 and 8 and their approved fields';
  END IF;
  IF (SELECT approved_content->'selected_sections' FROM public.read_shared_guidance_reports(s_unassigned))
      IS DISTINCT FROM '["attention_concentration","social_behaviour"]'::jsonb THEN
    RAISE EXCEPTION 'Second student did not receive independent section permissions';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000002', true);
  SELECT approved_content INTO projection FROM public.read_shared_guidance_reports(s_assigned);
  IF projection->'selected_sections' IS DISTINCT FROM '["attention_concentration","monthly_assessment"]'::jsonb
    OR projection->'selected_observations' IS DISTINCT FROM '{}'::jsonb
    OR projection->'manual_notes' IS DISTINCT FROM '{"attention_concentration":"Approved staff note"}'::jsonb
    OR projection ? 'guidance_summary' THEN
    RAISE EXCEPTION 'Assigned staff did not receive only the approved sections and fields';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000004', true);
  IF EXISTS (SELECT 1 FROM public.read_shared_guidance_reports()) THEN
    RAISE EXCEPTION 'Unassigned staff can view a restricted report';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000003', true);
  PERFORM public.save_psychology_guidance(
    report_input || '{"section_permissions":{}}'::jsonb, '[]'::jsonb
  );
  PERFORM public.revoke_psychology_guidance(second_report_id);
  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000001', true);
  IF EXISTS (SELECT 1 FROM public.read_shared_guidance_reports()) THEN
    RAISE EXCEPTION 'Removed section permissions or report revocation left access active';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000005', true);
  INSERT INTO public.student_stress_assessments(institution_id, student_id, psychologist_id, stress_level, assessment_date, created_at)
    VALUES (inst, s_assigned, other_psych_id, 1, '2026-11-01', '2026-11-01 09:00:00+00');
  BEGIN
    INSERT INTO public.psychology_report_shares(institution_id, psychologist_id, student_id, resource_type, resource_id, recipient_type)
      VALUES (inst, other_psych_id, s_assigned, 'stress_assessment', stress_id, 'admin');
    RAISE EXCEPTION 'A stress share was accepted from a psychologist who does not own the assessment';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000003', true);
  INSERT INTO public.student_stress_assessments(institution_id, student_id, psychologist_id, stress_level, assessment_date, created_at)
    VALUES
      (inst, s_assigned, psych_id, 2, '2026-10-01', '2026-10-01 09:00:00+00'),
      (inst, s_assigned, psych_id, 5, '2026-12-01', '2026-12-01 09:00:00+00'),
      (inst, s_assigned, psych_id, 5, '2026-11-29', '2026-12-01 09:01:00+00');

  INSERT INTO public.psychology_report_shares(
    institution_id, psychologist_id, student_id, resource_type, resource_id, recipient_type, approved_fields, shared_at
  ) VALUES (inst, psych_id, s_assigned, 'stress_assessment', stress_id, 'admin', '{"include_stress_trend":true}', '2026-11-30 10:00:00+00');
  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000001', true);
  IF (SELECT trend FROM public.read_shared_student_stress(s_assigned)) IS DISTINCT FROM expected_trend THEN
    RAISE EXCEPTION 'Direct stress share included records outside its approved assessment history';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000003', true);
  INSERT INTO public.psychology_report_shares(
    institution_id, psychologist_id, student_id, resource_type, resource_id, recipient_type, recipient_staff_id
  ) VALUES (inst, psych_id, s_assigned, 'stress_assessment', stress_id, 'specific_staff', teacher_a);

  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000002', true);
  IF EXISTS (SELECT 1 FROM public.read_shared_guidance_reports(s_assigned))
    OR (SELECT stress_level FROM public.read_shared_student_stress(s_assigned)) IS DISTINCT FROM 4::smallint THEN
    RAISE EXCEPTION 'Assigned staff could not read a standalone stress share';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000004', true);
  IF EXISTS (SELECT 1 FROM public.read_shared_student_stress(s_assigned) WHERE has_shared_stress) THEN
    RAISE EXCEPTION 'An unapproved staff member could read a standalone stress share';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000003', true);
  UPDATE public.psychology_report_shares SET is_active = false, revoked_at = now() WHERE resource_id = stress_id;
  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000002', true);
  IF EXISTS (SELECT 1 FROM public.read_shared_student_stress(s_assigned) WHERE has_shared_stress) THEN
    RAISE EXCEPTION 'Revoked standalone stress share remained visible to staff';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000003', true);
  PERFORM public.save_psychology_guidance(
    report_input || jsonb_build_object(
      'stress_assessment_id', stress_id, 'shared_stress_level', 4, 'share_stress_level', true,
      'share_stress_trend', true, 'share_with_student', true, 'student_approved_content', '{"summary":"Approved guidance"}'::jsonb
    ),
    '[
      {"recipient_type":"admin","approved_fields":{"include_stress_level":true,"include_stress_trend":true}},
      {"recipient_type":"student","approved_fields":{"share_with_student":true,"include_stress_level":true}}
    ]'::jsonb
  );
  PERFORM set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000001', true);
  IF (SELECT trend FROM public.read_shared_student_stress(s_assigned)) IS DISTINCT FROM expected_trend THEN
    RAISE EXCEPTION 'Guidance stress share included records outside its approved assessment history';
  END IF;
  IF (SELECT shared_stress_level FROM public.read_student_approved_guidance(s_assigned)) IS DISTINCT FROM 4::smallint THEN
    RAISE EXCEPTION 'The explicitly approved student guidance or stress level was unavailable';
  END IF;
END $$;

ROLLBACK;
