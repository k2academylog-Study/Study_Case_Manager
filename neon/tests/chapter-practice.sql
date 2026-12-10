begin;

do $$
declare
  site uuid := gen_random_uuid();
  yr uuid := gen_random_uuid();
  grade uuid := gen_random_uuid();
  batch_id uuid := gen_random_uuid();
  teacher uuid := gen_random_uuid();
  account_id uuid := gen_random_uuid();
  profile_id uuid := gen_random_uuid();
  subject_id uuid := gen_random_uuid();
  other_subject uuid := gen_random_uuid();
  assignment_id uuid := gen_random_uuid();
  curriculum uuid := gen_random_uuid();
  other_curriculum uuid := gen_random_uuid();
  chapter_one uuid := gen_random_uuid();
  chapter_two uuid := gen_random_uuid();
  wrong_chapter uuid := gen_random_uuid();
  request_id uuid := gen_random_uuid();
  saved_id uuid;
  session jsonb := jsonb_build_object('staff_assignment_id', assignment_id, 'request_id', request_id,
    'status', 'completed', 'date', '2026-12-10', 'notes', 'Practice Mode: Revision, Self Study');
  practice jsonb := jsonb_build_array(
    jsonb_build_object('chapter_id', chapter_one, 'activities', array['Revision']),
    jsonb_build_object('chapter_id', chapter_two, 'activities', array['Self Study'])
  );
begin
  insert into public.institutions (id, name) values (site, 'Practice Academy');
  insert into public.academic_years (id, institution_id, name, starts_on, ends_on)
    values (yr, site, '2026-27', '2026-04-01', '2027-03-31');
  insert into public.classes (id, institution_id, name) values (grade, site, 'Class 6');
  insert into public.batches (id, institution_id, class_id, academic_year_id, name)
    values (batch_id, site, grade, yr, 'Batch A');
  insert into public.staff (id, institution_id, name) values (teacher, site, 'Practice teacher');
  insert into auth.users (id, email) values (account_id, 'chapter-practice@example.test');
  insert into public.profiles (id, user_id, institution_id, staff_id, display_name)
    values (profile_id, account_id, site, teacher, 'Practice teacher');
  insert into public.user_roles (institution_id, profile_id, role) values (site, profile_id, 'staff');
  insert into public.subjects (id, institution_id, name) values (subject_id, site, 'Science'), (other_subject, site, 'English');
  insert into public.staff_assignments (id, institution_id, staff_id, batch_id, subject_id)
    values (assignment_id, site, teacher, batch_id, subject_id);
  insert into public.syllabi (id, institution_id, academic_year_id, class_id, subject_id, name) values
    (curriculum, site, yr, grade, subject_id, 'Science syllabus'), (other_curriculum, site, yr, grade, other_subject, 'English syllabus');
  insert into public.chapters (id, institution_id, syllabus_id, name) values
    (chapter_one, site, curriculum, 'Forces'), (chapter_two, site, curriculum, 'Motion'),
    (wrong_chapter, site, other_curriculum, 'Reading');

  set local role authenticated;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', account_id, 'role', 'authenticated')::text, true);
  saved_id := public.record_class_session_with_practice(session, '{}', '{}', '[]', '{}', practice);
  if (select practice_entries from public.class_sessions where id = saved_id) is distinct from practice then
    raise exception 'The practice activities were not stored separately by chapter.';
  end if;

  begin
    perform public.record_class_session_with_practice(session || '{"notes":"Rejected edit"}'::jsonb, '{}', '{}', '[]', '{}',
      jsonb_build_array(jsonb_build_object('chapter_id', wrong_chapter, 'activities', array['Revision'])));
    raise exception 'A chapter from another subject was accepted.' using errcode = 'XX000';
  exception when raise_exception then null;
  end;
  if (select practice_entries from public.class_sessions where id = saved_id) is distinct from practice
    or (select notes from public.class_sessions where id = saved_id) is distinct from (session->>'notes')
  then
    raise exception 'An invalid chapter changed the existing attendance session.';
  end if;

  perform public.record_class_session(session, '{}', '{}', '[]', '{}');
  if (select practice_entries from public.class_sessions where id = saved_id) is distinct from practice then
    raise exception 'An attendance edit without practice entries erased the recorded activities.';
  end if;
  perform public.record_class_session_with_practice(session, '{}', '{}', '[]', '{}', '[]');
  if (select practice_entries from public.class_sessions where id = saved_id) is distinct from '[]'::jsonb then
    raise exception 'Removing practice activities did not clear the stored entries.';
  end if;
end;
$$;

rollback;
