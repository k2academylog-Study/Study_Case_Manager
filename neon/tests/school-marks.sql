begin;

insert into public.institutions (id, name) values
  ('a6000000-0000-4000-8000-000000000001', 'School Marks Academy');
insert into public.academic_years (id, institution_id, name, starts_on, ends_on) values
  ('a6100000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000001', '2026-27', '2026-04-01', '2027-03-31');
insert into public.classes (id, institution_id, name) values
  ('a6200000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000001', '8th Std'),
  ('a6200000-0000-4000-8000-000000000002', 'a6000000-0000-4000-8000-000000000001', 'Grade XII');
insert into public.batches (id, institution_id, class_id, academic_year_id, name) values
  ('a6300000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000001', 'a6200000-0000-4000-8000-000000000001', 'a6100000-0000-4000-8000-000000000001', 'A'),
  ('a6300000-0000-4000-8000-000000000002', 'a6000000-0000-4000-8000-000000000001', 'a6200000-0000-4000-8000-000000000002', 'a6100000-0000-4000-8000-000000000001', 'B'),
  ('a6300000-0000-4000-8000-000000000003', 'a6000000-0000-4000-8000-000000000001', 'a6200000-0000-4000-8000-000000000002', 'a6100000-0000-4000-8000-000000000001', 'C');
insert into public.staff (id, institution_id, name) values
  ('a6400000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000001', 'School marks teacher');
insert into auth.users (id, email) values
  ('a6500000-0000-4000-8000-000000000001', 'school-marks-teacher@example.test'),
  ('a6500000-0000-4000-8000-000000000002', 'school-marks-admin@example.test');
insert into public.profiles (id, user_id, institution_id, staff_id, display_name) values
  ('a6600000-0000-4000-8000-000000000001', 'a6500000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000001', 'a6400000-0000-4000-8000-000000000001', 'School marks teacher'),
  ('a6600000-0000-4000-8000-000000000002', 'a6500000-0000-4000-8000-000000000002', 'a6000000-0000-4000-8000-000000000001', null, 'School marks administrator');
insert into public.user_roles (institution_id, profile_id, role) values
  ('a6000000-0000-4000-8000-000000000001', 'a6600000-0000-4000-8000-000000000001', 'staff'),
  ('a6000000-0000-4000-8000-000000000001', 'a6600000-0000-4000-8000-000000000002', 'admin');
insert into public.subjects (id, institution_id, name) values
  ('a6700000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000001', 'English');
insert into public.staff_assignments (institution_id, staff_id, batch_id, subject_id)
select institution_id, 'a6400000-0000-4000-8000-000000000001', id, 'a6700000-0000-4000-8000-000000000001'
from public.batches where id in ('a6300000-0000-4000-8000-000000000001', 'a6300000-0000-4000-8000-000000000002');
insert into public.students (id, institution_id, batch_id, name, admission_number, school_name, stream) values
  ('a6800000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000001', 'a6300000-0000-4000-8000-000000000001', 'Class 8 student', 'SCHOOL-1', null, null),
  ('a6800000-0000-4000-8000-000000000002', 'a6000000-0000-4000-8000-000000000001', 'a6300000-0000-4000-8000-000000000002', 'Class 12 student', 'SCHOOL-2', null, 'Commerce with Mathematics');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a6500000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select public.save_student_profile(
  'a6800000-0000-4000-8000-000000000001',
  '{"name":"Class 8 student","admission_number":"SCHOOL-1","batch_id":"a6300000-0000-4000-8000-000000000001","school_name":"Greenfield School"}',
  false
);
select set_config('request.jwt.claims', '{"sub":"a6500000-0000-4000-8000-000000000001","role":"authenticated"}', true);

do $$
declare
  middle constant uuid := 'a6300000-0000-4000-8000-000000000001';
  senior constant uuid := 'a6300000-0000-4000-8000-000000000002';
  unassigned constant uuid := 'a6300000-0000-4000-8000-000000000003';
  junior_student constant uuid := 'a6800000-0000-4000-8000-000000000001';
  senior_student constant uuid := 'a6800000-0000-4000-8000-000000000002';
  marks_date constant date := '2026-12-10';
  junior_exam uuid;
  senior_exam uuid;
  result jsonb;
  invalid_row jsonb;
begin
  result := public.read_school_marks(middle, null);
  if result #>> '{students,0,school_name}' is distinct from 'Greenfield School'
    or result #> '{students,0,subjects}' is distinct from '["Tamil","English","Mathematics","Science","Social Science"]'::jsonb
    or jsonb_array_length(result->'students') <> 1 then
    raise exception 'Class 8 roster returned unexpected school or subject data.';
  end if;

  result := public.read_school_marks(senior, null);
  if result #> '{students,0,subjects}' is distinct from '["Accountancy", "Business Studies", "Economics", "Mathematics"]'::jsonb then
    raise exception 'Legacy Class 12 subject eligibility was lost.';
  end if;

  junior_exam := public.save_school_marks(middle, 'Quarterly', marks_date, 50,
    jsonb_build_array(jsonb_build_object('student_id', junior_student, 'subject', 'Tamil', 'marks', 0)));
  senior_exam := public.save_school_marks(senior, 'Quarterly', marks_date, 100,
    jsonb_build_array(jsonb_build_object('student_id', senior_student, 'subject', 'Accountancy', 'marks', 97.25)));
  if junior_exam is distinct from public.save_school_marks(middle, 'quarterly', marks_date, 50,
    jsonb_build_array(jsonb_build_object('student_id', junior_student, 'subject', 'English', 'marks', 42))) then
    raise exception 'Saving another score created a duplicate school exam.';
  end if;
  result := public.read_school_marks(middle, junior_exam);
  if jsonb_array_length(result->'marks') <> 2 or not (result->'marks') @> '[{"subject":"tamil","marks":0}]'::jsonb then
    raise exception 'Saving another score lost the existing zero mark.';
  end if;

  for invalid_row in select value from jsonb_array_elements(jsonb_build_array(
    jsonb_build_object('student_id', junior_student, 'subject', 'English', 'marks', 23),
    jsonb_build_object('student_id', senior_student, 'subject', 'Physics', 'marks', 23),
    jsonb_build_object('student_id', senior_student, 'subject', 'Economics', 'marks', 101)
  )) loop
    begin
      perform public.save_school_marks(senior, 'Quarterly', marks_date, 100, jsonb_build_array(invalid_row));
      raise exception 'An invalid school mark was accepted.' using errcode = 'XX000';
    exception when raise_exception then null;
    end;
  end loop;

  begin
    perform public.read_school_marks(unassigned, null);
    raise exception 'An unassigned batch was readable.';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.read_school_marks(middle, senior_exam);
    raise exception 'A different batch exam was readable.';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_school_marks(unassigned, 'Quarterly', marks_date, 50,
      jsonb_build_array(jsonb_build_object('student_id', senior_student, 'subject', 'Accountancy', 'marks', 30)));
    raise exception 'An unassigned batch was writable.';
  exception when insufficient_privilege then null;
  end;

  result := public.read_school_marks(senior, senior_exam);
  if result #>> '{marks,0,marks}' is distinct from '97.25' then
    raise exception 'The saved decimal mark was lost.';
  end if;
  perform public.save_school_marks(senior, 'Quarterly', marks_date, 100,
    jsonb_build_array(jsonb_build_object('student_id', senior_student, 'subject', 'Accountancy', 'marks', null)));
  if public.read_school_marks(senior, senior_exam)->'marks' is distinct from '[]'::jsonb then
    raise exception 'Clearing a score did not remove it.';
  end if;
end;
$$;

rollback;
