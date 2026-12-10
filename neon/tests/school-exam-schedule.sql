begin;

do $$
declare
  site uuid := gen_random_uuid();
  yr uuid := gen_random_uuid();
  class_12 uuid := gen_random_uuid();
  class_11 uuid := gen_random_uuid();
  batch_a uuid := gen_random_uuid();
  batch_b uuid := gen_random_uuid();
  batch_c uuid := gen_random_uuid();
  teacher_a uuid := gen_random_uuid();
  teacher_b uuid := gen_random_uuid();
  account_a uuid := gen_random_uuid();
  account_b uuid := gen_random_uuid();
  account_admin uuid := gen_random_uuid();
  profile_a uuid := gen_random_uuid();
  profile_b uuid := gen_random_uuid();
  profile_admin uuid := gen_random_uuid();
  maths uuid := gen_random_uuid();
  physics_exam uuid := gen_random_uuid();
  chemistry_exam uuid := gen_random_uuid();
  older_class_exam uuid := gen_random_uuid();
  visible uuid[];
begin
  insert into public.institutions (id, name) values (site, 'Exam Schedule Academy');
  insert into public.academic_years (id, institution_id, name, starts_on, ends_on)
    values (yr, site, '2026-27', '2026-04-01', '2027-03-31');
  insert into public.classes (id, institution_id, name) values (class_12, site, 'Class 12'), (class_11, site, 'Class 11');
  insert into public.batches (id, institution_id, class_id, academic_year_id, name) values
    (batch_a, site, class_12, yr, 'Batch A'), (batch_b, site, class_12, yr, 'Batch B'), (batch_c, site, class_11, yr, 'Batch A');
  insert into public.staff (id, institution_id, name) values
    (teacher_a, site, 'ARR teacher'), (teacher_b, site, 'Other school teacher');
  insert into auth.users (id, email) values
    (account_a, 'exam-schedule-arr@example.test'), (account_b, 'exam-schedule-other@example.test'),
    (account_admin, 'exam-schedule-admin@example.test');
  insert into public.profiles (id, user_id, institution_id, staff_id, display_name) values
    (profile_a, account_a, site, teacher_a, 'ARR teacher'),
    (profile_b, account_b, site, teacher_b, 'Other school teacher'),
    (profile_admin, account_admin, site, null, 'Schedule admin');
  insert into public.user_roles (institution_id, profile_id, role) values
    (site, profile_a, 'staff'), (site, profile_b, 'staff'), (site, profile_admin, 'admin');
  insert into public.subjects (id, institution_id, name) values (maths, site, 'Mathematics');
  insert into public.staff_assignments (institution_id, staff_id, batch_id, subject_id, active) values
    (site, teacher_a, batch_a, maths, true), (site, teacher_b, batch_b, maths, true), (site, teacher_a, batch_c, maths, false);
  insert into public.students (institution_id, batch_id, name, admission_number, school_name, active, academic_status) values
    (site, batch_a, 'ARR student', 'EXAM-1', '  ARR   School ', true, 'enrolled'),
    (site, batch_a, 'Withdrawn student', 'EXAM-2', 'Other School', true, 'withdrawn'),
    (site, batch_b, 'Other school student', 'EXAM-3', 'Other School', true, 'enrolled'),
    (site, batch_b, 'Inactive ARR student', 'EXAM-4', 'ARR School', false, 'enrolled'),
    (site, batch_c, 'Class 11 ARR student', 'EXAM-5', 'ARR School', true, 'enrolled');

  set local role authenticated;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', account_admin, 'role', 'authenticated')::text, true);
  insert into public.school_exam_schedule (id, institution_id, school_name, class_id, subject_name, exam_on, exam_time) values
    (physics_exam, site, 'arr school', class_12, 'Physics', '2026-12-13', '09:30'),
    (chemistry_exam, site, 'Other School', class_12, 'Chemistry', '2026-12-13', null),
    (older_class_exam, site, 'ARR School', class_11, 'Physics', '2026-12-13', null);
  if public.list_exam_schedule_schools() is distinct from '["ARR School", "Other School"]'::jsonb then
    raise exception 'The admin school picker did not include the enrolled schools.';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', account_a, 'role', 'authenticated')::text, true);
  select array_agg(id) into visible from public.school_exam_schedule;
  if visible is distinct from array[physics_exam] then
    raise exception 'The Class 12 ARR teacher received an incorrect exam schedule.';
  end if;
  if public.list_exam_schedule_schools() is distinct from '[]'::jsonb then
    raise exception 'A staff account could read the admin school list.';
  end if;
  begin
    insert into public.school_exam_schedule (institution_id,school_name,class_id,subject_name,exam_on)
      values (site,'ARR School',class_12,'Mathematics','2026-12-14');
    raise exception 'A staff account could schedule an exam.';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', account_b, 'role', 'authenticated')::text, true);
  select array_agg(id) into visible from public.school_exam_schedule;
  if visible is distinct from array[chemistry_exam] then
    raise exception 'The other batch received an exam for an inactive or out-of-batch student.';
  end if;
end;
$$;

rollback;
