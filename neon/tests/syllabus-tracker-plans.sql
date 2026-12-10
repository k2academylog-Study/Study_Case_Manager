begin;

do $$
declare
  site uuid := gen_random_uuid();
  yr uuid := gen_random_uuid();
  cl uuid := gen_random_uuid();
  staff_batch uuid := gen_random_uuid();
  teacher uuid := gen_random_uuid();
  admin_account uuid := gen_random_uuid();
  staff_account uuid := gen_random_uuid();
  admin_profile uuid := gen_random_uuid();
  staff_profile uuid := gen_random_uuid();
  subject_id uuid := gen_random_uuid();
  other_subject uuid := gen_random_uuid();
  syllabus_id uuid := gen_random_uuid();
  other_syllabus uuid := gen_random_uuid();
  chapter_id uuid := gen_random_uuid();
  other_chapter uuid := gen_random_uuid();
  topic_id uuid := gen_random_uuid();
  other_topic uuid := gen_random_uuid();
  subtopic_id uuid := gen_random_uuid();
  target_items jsonb := jsonb_build_array(jsonb_build_object('kind','topic','id',topic_id));
  subtopic_items jsonb := jsonb_build_array(jsonb_build_object('kind','subtopic','id',subtopic_id));
  period_start constant date := '2026-06-01';
begin
  insert into public.institutions (id, name) values (site, 'Syllabus planning academy');
  insert into public.academic_years (id, institution_id, name, starts_on, ends_on)
    values (yr, site, '2026-27', '2026-04-01', '2027-03-31');
  insert into public.classes (id, institution_id, name) values (cl, site, 'Class 8');
  insert into public.batches (id, institution_id, class_id, academic_year_id, name)
    values (staff_batch, site, cl, yr, 'Batch A');
  insert into public.staff (id, institution_id, name) values (teacher, site, 'Planning teacher');
  insert into auth.users (id, email) values
    (admin_account, 'syllabus-plan-admin@example.test'), (staff_account, 'syllabus-plan-staff@example.test');
  insert into public.profiles (id, user_id, institution_id, staff_id, display_name) values
    (admin_profile, admin_account, site, null, 'Planning administrator'),
    (staff_profile, staff_account, site, teacher, 'Planning teacher');
  insert into public.user_roles (institution_id, profile_id, role) values
    (site, admin_profile, 'admin'), (site, staff_profile, 'staff');
  insert into public.subjects (id, institution_id, name) values (subject_id, site, 'Science'), (other_subject, site, 'Tamil');
  insert into public.syllabi (id, institution_id, academic_year_id, class_id, subject_id, name) values
    (syllabus_id, site, yr, cl, subject_id, 'Science syllabus'),
    (other_syllabus, site, yr, cl, other_subject, 'Tamil syllabus');
  insert into public.chapters (id, institution_id, syllabus_id, name) values
    (chapter_id, site, syllabus_id, 'Science chapter'), (other_chapter, site, other_syllabus, 'Tamil chapter');
  insert into public.topics (id, institution_id, chapter_id, name) values
    (topic_id, site, chapter_id, 'Science topic'), (other_topic, site, other_chapter, 'Tamil topic');
  insert into public.subtopics (id, institution_id, topic_id, name) values (subtopic_id, site, topic_id, 'Science subtopic');

  set local role authenticated;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', admin_account, 'role', 'authenticated')::text, true);
  perform public.save_subject_syllabus_plan(staff_batch, subject_id, 'week', period_start, target_items);
  perform public.save_subject_syllabus_plan(staff_batch, subject_id, 'month', period_start, target_items);
  perform public.save_subject_syllabus_plan(staff_batch, subject_id, 'week', period_start, subtopic_items);
  if (select count(*) from public.syllabus_tracker_plans) <> 2
    or (select items from public.syllabus_tracker_plans where period = 'week') is distinct from subtopic_items
    or (select items from public.syllabus_tracker_plans where period = 'month') is distinct from target_items
  then
    raise exception 'Weekly updates must preserve the separate monthly plan.';
  end if;

  begin
    perform public.save_subject_syllabus_plan(staff_batch, subject_id, 'week', period_start,
      jsonb_build_array(jsonb_build_object('kind','topic','id',other_topic)));
    raise exception 'The plan accepted a topic from another subject.' using errcode = 'XX000';
  exception when raise_exception then null;
  end;
  begin
    perform public.save_subject_syllabus_plan(staff_batch, subject_id, 'week', period_start + 1, target_items);
    raise exception 'The plan accepted a weekly period starting outside Monday.' using errcode = 'XX000';
  exception when raise_exception then null;
  end;
  begin
    perform public.save_subject_syllabus_plan(staff_batch, subject_id, 'week', period_start, target_items || subtopic_items);
    raise exception 'The plan counted both the whole topic and its subtopic.' using errcode = 'XX000';
  exception when raise_exception then null;
  end;
  perform public.save_subject_syllabus_plan(staff_batch, other_subject, 'week', period_start,
    jsonb_build_array(jsonb_build_object('kind','topic','id',other_topic)));
  perform public.save_subject_syllabus_plan(staff_batch, subject_id, 'week', period_start, '[]'::jsonb);
  if (select count(*) from public.syllabus_tracker_plans) <> 2
    or (select period from public.syllabus_tracker_plans plan where plan.subject_id = other_subject) is distinct from 'week'
  then
    raise exception 'Removing the weekly plan changed the monthly plan or a different subject.';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', staff_account, 'role', 'authenticated')::text, true);
  if exists (select 1 from public.syllabus_tracker_plans) then raise exception 'Staff could read admin plans.'; end if;
  begin
    perform public.save_subject_syllabus_plan(staff_batch, subject_id, 'week', period_start, target_items);
    raise exception 'Staff could save an admin plan.';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
