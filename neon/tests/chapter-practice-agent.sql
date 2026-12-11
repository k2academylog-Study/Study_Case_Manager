begin;

do $$
declare
  site uuid := gen_random_uuid();
  year_id uuid := gen_random_uuid();
  class_id uuid := gen_random_uuid();
  batch_a uuid := gen_random_uuid();
  batch_b uuid := gen_random_uuid();
  subject_id uuid := gen_random_uuid();
  teacher_a uuid := gen_random_uuid();
  teacher_b uuid := gen_random_uuid();
  account_a uuid := gen_random_uuid();
  account_b uuid := gen_random_uuid();
  profile_a uuid := gen_random_uuid();
  profile_b uuid := gen_random_uuid();
  assignment_a uuid := gen_random_uuid();
  assignment_b uuid := gen_random_uuid();
  curriculum uuid := gen_random_uuid();
  chapter_id uuid := gen_random_uuid();
  topic_id uuid := gen_random_uuid();
  subtopic_a uuid := gen_random_uuid();
  subtopic_b uuid := gen_random_uuid();
  session_payload jsonb := jsonb_build_object('staff_assignment_id', assignment_a, 'status', 'completed');
  sender constant text := 'Chapter Practice Agent';
  session_id uuid;
begin
  insert into public.institutions (id, name) values (site, 'Chapter Reminder Academy');
  insert into public.institution_settings (institution_id, institution_name, timezone)
    values (site, 'Chapter Reminder Academy', 'Asia/Kolkata');
  insert into public.academic_years (id, institution_id, name, starts_on, ends_on)
    values (year_id, site, '2026-27', '2026-04-01', '2027-03-31');
  insert into public.classes (id, institution_id, name) values (class_id, site, 'Class 6');
  insert into public.batches (id, institution_id, class_id, academic_year_id, name)
    values (batch_a, site, class_id, year_id, 'Batch A'), (batch_b, site, class_id, year_id, 'Batch B');
  insert into public.subjects (id, institution_id, name) values (subject_id, site, 'Science');
  insert into public.staff (id, institution_id, name) values (teacher_a, site, 'Teacher A'), (teacher_b, site, 'Teacher B');
  insert into auth.users (id, email)
    values (account_a, 'chapter-agent-a@example.test'), (account_b, 'chapter-agent-b@example.test');
  insert into public.profiles (id, institution_id, user_id, staff_id, display_name)
    values (profile_a, site, account_a, teacher_a, 'Teacher A'), (profile_b, site, account_b, teacher_b, 'Teacher B');
  insert into public.user_roles (institution_id, profile_id, role)
    values (site, profile_a, 'staff'), (site, profile_b, 'staff');
  insert into public.staff_assignments (id, institution_id, staff_id, batch_id, subject_id)
    values (assignment_a, site, teacher_a, batch_a, subject_id), (assignment_b, site, teacher_b, batch_b, subject_id);
  insert into public.syllabi (id, institution_id, academic_year_id, class_id, subject_id, name)
    values (curriculum, site, year_id, class_id, subject_id, 'Science curriculum');
  insert into public.chapters (id, institution_id, syllabus_id, name)
    values (chapter_id, site, curriculum, 'Forces');
  insert into public.topics (id, institution_id, chapter_id, name) values (topic_id, site, chapter_id, 'Motion');
  insert into public.subtopics (id, institution_id, topic_id, name)
    values (subtopic_a, site, topic_id, 'Speed'), (subtopic_b, site, topic_id, 'Velocity');

  if has_function_privilege('authenticated', 'public.send_chapter_practice_reminders(timestamptz, uuid)', 'execute')
     or has_function_privilege('anon', 'public.send_chapter_practice_reminders(timestamptz, uuid)', 'execute') then
    raise exception 'A browser account can run the agent job.';
  end if;
  set local role authenticated;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', account_a)::text, true);
  session_id := public.record_class_session(
    session_payload || jsonb_build_object('date', '2026-12-09', 'request_id', gen_random_uuid()),
    '{}', array[subtopic_a], '[]', array[subtopic_b]);
  set local role service_role;
  if public.send_chapter_practice_reminders('2026-12-09 12:00+00', session_id) <> 0 then
    raise exception 'A partially completed chapter triggered a reminder.';
  end if;

  set local role authenticated;
  session_id := public.record_class_session(
    session_payload || jsonb_build_object('date', '2026-12-10', 'request_id', gen_random_uuid()),
    '{}', array[subtopic_b], '[]', '{}');
  set local role service_role;
  if public.send_chapter_practice_reminders('2026-12-10 11:59+00', gen_random_uuid()) <> 0
     or public.send_chapter_practice_reminders('2026-12-10 12:00+00', session_id) <> 1
     or public.send_chapter_practice_reminders('2026-12-10 12:15+00') <> 0 then
    raise exception 'Saving the completed chapter did not immediately produce exactly one reminder.';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', account_b)::text, true);
  if exists (select from public.notifications where staff_message_sender = sender) then
    raise exception 'The notification was visible to staff in another batch.';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', account_a)::text, true);
  if (select count(*) from public.notifications where staff_message_sender = sender and title like '%Problem Solving') <> 1 then
    raise exception 'Problem Solving did not reach the completing teacher.';
  end if;
  session_id := public.record_class_session_with_practice(
    session_payload || jsonb_build_object('date', '2026-12-11', 'request_id', gen_random_uuid()),
    '{}', '{}', '[]', '{}', jsonb_build_array(jsonb_build_object('chapter_id', chapter_id, 'activities', array['Problem Solving'])));
  set local role service_role;
  if public.send_chapter_practice_reminders('2026-12-11 12:00+00', session_id) <> 0
     or public.send_chapter_practice_reminders('2026-12-12 18:29+00') <> 0
     or public.send_chapter_practice_reminders('2026-12-12 18:30+00') <> 1
     or public.send_chapter_practice_reminders('2026-12-13 12:00+00') <> 0 then
    raise exception 'Activity was not sent once on the second local calendar day.';
  end if;

  set local role authenticated;
  session_id := public.record_class_session_with_practice(
    session_payload || jsonb_build_object('date', '2026-12-13', 'request_id', gen_random_uuid()),
    '{}', '{}', '[]', '{}', jsonb_build_array(jsonb_build_object('chapter_id', chapter_id, 'activities', array['Activity'])));
  set local role service_role;
  if public.send_chapter_practice_reminders('2026-12-13 12:15+00', session_id) <> 1
     or public.send_chapter_practice_reminders('2026-12-13 12:30+00') <> 0 then
    raise exception 'Activity did not unlock exactly one Class Test reminder.';
  end if;
  set local role authenticated;
  session_id := public.record_class_session_with_practice(
    session_payload || jsonb_build_object('date', '2026-12-14', 'request_id', gen_random_uuid()),
    '{}', '{}', '[]', '{}', jsonb_build_array(jsonb_build_object('chapter_id', chapter_id, 'activities', array['Class Test'])));
  if not exists (
    select from public.class_sessions session where session.id = session_id
      and session.practice_entries @> '[{"activities":["Class Test"]}]'
  ) then
    raise exception 'Class Test was not saved in Practice Mode.';
  end if;
  set local role service_role;
  if public.send_chapter_practice_reminders('2026-12-14 12:00+00') <> 0 then
    raise exception 'A finished chapter sequence produced another reminder.';
  end if;
end;
$$;

rollback;
