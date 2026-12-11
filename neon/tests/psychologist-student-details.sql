begin;

do $$
declare
  inst uuid := gen_random_uuid();
  school_year uuid := gen_random_uuid();
  class uuid := gen_random_uuid();
  batch uuid := gen_random_uuid();
  subject uuid := gen_random_uuid();
  teacher uuid := gen_random_uuid();
  psychologist_staff uuid := gen_random_uuid();
  psychologist_user uuid := gen_random_uuid();
  staff_user uuid := gen_random_uuid();
  admin_user uuid := gen_random_uuid();
  psychologist_profile uuid := gen_random_uuid();
  psychologist uuid := gen_random_uuid();
  staff_profile uuid := gen_random_uuid();
  admin_profile uuid := gen_random_uuid();
  student_id uuid := gen_random_uuid();
  other_student uuid := gen_random_uuid();
  assignment uuid := gen_random_uuid();
  completed_test uuid := gen_random_uuid();
  draft_test uuid := gen_random_uuid();
  school_exam uuid := gen_random_uuid();
  completed_session uuid := gen_random_uuid();
  draft_session uuid := gen_random_uuid();
  details jsonb;
  caller uuid;
begin
  insert into public.institutions(id, name) values (inst, 'Student Details Academy');
  insert into public.academic_years(id, institution_id, name, starts_on, ends_on)
    values (school_year, inst, '2026-27', '2026-04-01', '2027-03-31');
  insert into public.classes(id, institution_id, name) values (class, inst, 'Class 10');
  insert into public.batches(id, institution_id, class_id, academic_year_id, name)
    values (batch, inst, class, school_year, 'Batch A');
  insert into public.subjects(id, institution_id, name) values (subject, inst, 'Physics');
  insert into public.staff(id, institution_id, name)
    values (teacher, inst, 'Teacher'), (psychologist_staff, inst, 'Psychologist');
  insert into auth.users(id, email)
    values (psychologist_user, 'student-details-psychologist@example.test'),
           (staff_user, 'student-details-staff@example.test'),
           (admin_user, 'student-details-admin@example.test');
  insert into public.profiles(id, institution_id, user_id, staff_id, display_name)
    values (psychologist_profile, inst, psychologist_user, psychologist_staff, 'Psychologist'),
           (staff_profile, inst, staff_user, teacher, 'Teacher'),
           (admin_profile, inst, admin_user, null, 'Administrator');
  insert into public.user_roles(institution_id, profile_id, role)
    values (inst, psychologist_profile, 'psychologist'), (inst, staff_profile, 'staff'), (inst, admin_profile, 'admin');
  insert into public.psychologist_profiles(id, institution_id, user_id, staff_id, account_status)
    values (psychologist, inst, psychologist_user, psychologist_staff, 'active');
  insert into public.students(id, institution_id, batch_id, name, admission_number, admission_date)
    values (student_id, inst, batch, 'Assigned Student', 'DETAILS-1', '2026-04-01'),
           (other_student, inst, batch, 'Unassigned Student', 'DETAILS-2', '2026-04-01');
  insert into public.psychologist_student_assignments(institution_id, psychologist_id, student_id)
    values (inst, psychologist, student_id);
  insert into public.staff_assignments(id, institution_id, batch_id, staff_id, subject_id)
    values (assignment, inst, batch, teacher, subject);

  INSERT INTO public.assessments(id, institution_id, staff_assignment_id, title, assessment_type, assessment_on, max_marks, pass_marks)
    VALUES (completed_test, inst, assignment, 'Unit Test', 'unit_test', '2026-12-01', 50, 20),
           (draft_test, inst, assignment, 'Draft Test', 'unit_test', '2026-12-02', 50, 20);
  INSERT INTO public.assessment_scores(institution_id, assessment_id, student_id, status, marks, draft)
    VALUES (inst, completed_test, student_id, 'evaluated', 0, false),
           (inst, draft_test, student_id, 'evaluated', 19, true),
           (inst, completed_test, other_student, 'evaluated', 40, false);
  INSERT INTO public.school_exams(id, institution_id, batch_id, title, exam_on, max_marks)
    VALUES (school_exam, inst, batch, 'Term Exam', '2026-12-03', 100);
  INSERT INTO public.school_marks(institution_id, exam_id, student_id, subject, marks)
    VALUES (inst, school_exam, student_id, 'science', 93.5);
  INSERT INTO public.class_sessions(id, institution_id, staff_assignment_id, date, duration_minutes, status, request_id)
    VALUES (completed_session, inst, assignment, '2026-12-04', 45, 'completed', gen_random_uuid()),
           (draft_session, inst, assignment, '2026-12-05', 45, 'draft', gen_random_uuid());
  INSERT INTO public.attendance_records(institution_id, session_id, student_id, status, attentive, assignment_submitted)
    VALUES (inst, completed_session, student_id, 'late', true, true),
           (inst, draft_session, student_id, 'absent', false, false);

  IF has_function_privilege('anon', 'public.read_psychologist_student_details(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous accounts can execute Student Details';
  END IF;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', psychologist_user)::text, true);
  details := public.read_psychologist_student_details(student_id);
  IF jsonb_array_length(details->'tests') <> 1
    OR NOT (details->'tests' @> '[{"title":"Unit Test","subject":"Physics","marks":0,"max_marks":50}]')
    OR jsonb_array_length(details->'schoolMarks') <> 1
    OR NOT (details->'schoolMarks' @> '[{"title":"Term Exam","subject":"science","marks":93.5,"max_marks":100}]')
    OR jsonb_array_length(details->'attendance') <> 1
    OR NOT (details->'attendance' @> '[{"date":"2026-12-04","status":"late","attentive":true,"assignment_submitted":true}]') THEN
    RAISE EXCEPTION 'Student Details returned incorrect results: %', details;
  END IF;
  BEGIN
    PERFORM public.read_psychologist_student_details(other_student);
    RAISE EXCEPTION 'A psychologist could read an unassigned student';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  FOREACH caller IN ARRAY ARRAY[admin_user, staff_user] LOOP
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', caller)::text, true);
    BEGIN
      PERFORM public.read_psychologist_student_details(student_id);
      RAISE EXCEPTION 'A non-psychologist could read Student Details';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
END $$;

rollback;
