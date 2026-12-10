begin;

alter table public.class_sessions
  add column practice_entries jsonb
  check (
    practice_entries is null
    or (jsonb_typeof(practice_entries) = 'array' and jsonb_array_length(practice_entries) <= 500)
  );

create function public.record_class_session_with_practice(
  p_session jsonb, p_topics uuid[], p_subtopics uuid[], p_roster jsonb,
  p_in_progress_subtopics uuid[], p_practice_entries jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  saved_session uuid;
  curriculum uuid;
  allowed constant text[] := array['Problem Solving', 'Activity', 'Self Study', 'Revision', 'Library', 'Handwriting'];
begin
  if jsonb_typeof(p_practice_entries) is distinct from 'array' then
    raise exception 'Choose a chapter for each Practice Mode activity.';
  end if;
  if jsonb_array_length(p_practice_entries) > 500 then
    raise exception 'Select up to 500 chapters per session.';
  end if;

  -- Keep existing permissions, attendance, and progress writes in the same transaction.
  saved_session := public.record_class_session(p_session, p_topics, p_subtopics, p_roster, p_in_progress_subtopics);

  select syllabus.id into curriculum
  from public.class_sessions session
  join public.staff_assignments assignment on assignment.id = session.staff_assignment_id
    and assignment.institution_id = session.institution_id
  join public.batches batch on batch.id = assignment.batch_id and batch.institution_id = assignment.institution_id
  join public.syllabi syllabus on syllabus.institution_id = batch.institution_id
    and syllabus.class_id = batch.class_id and syllabus.academic_year_id = batch.academic_year_id
    and syllabus.subject_id = assignment.subject_id
  where session.id = saved_session and session.institution_id = public.actor_institution();

  if exists (
    select 1
    from jsonb_to_recordset(p_practice_entries) as entry(chapter_id uuid, activities text[])
    left join public.chapters chapter on chapter.id = entry.chapter_id and chapter.syllabus_id = curriculum
    where chapter.id is null or coalesce(cardinality(entry.activities), 0) < 1
      or array_position(entry.activities, null) is not null
      or not (entry.activities <@ allowed)
      or cardinality(entry.activities) <> (select count(distinct activity) from unnest(entry.activities) activity)
  ) then
    raise exception 'Choose Practice Mode activities and chapters from this batch and subject.';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_practice_entries) as entry(chapter_id uuid)
    group by entry.chapter_id having count(*) > 1
  ) then
    raise exception 'Enter each practice chapter once per session.';
  end if;

  update public.class_sessions set practice_entries = p_practice_entries
  where id = saved_session and institution_id = public.actor_institution();
  return saved_session;
end;
$$;

revoke all on function public.record_class_session_with_practice(jsonb, uuid[], uuid[], jsonb, uuid[], jsonb)
  from public, anon, authenticated;
grant execute on function public.record_class_session_with_practice(jsonb, uuid[], uuid[], jsonb, uuid[], jsonb)
  to authenticated, service_role;

commit;
