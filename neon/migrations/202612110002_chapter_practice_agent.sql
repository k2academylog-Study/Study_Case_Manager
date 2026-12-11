begin;

create or replace function public.record_class_session_with_practice(
  p_session jsonb, p_topics uuid[], p_subtopics uuid[], p_roster jsonb,
  p_in_progress_subtopics uuid[], p_practice_entries jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  saved_session uuid;
  curriculum uuid;
  allowed constant text[] := array['Problem Solving', 'Activity', 'Self Study', 'Revision', 'Library', 'Handwriting', 'Class Test'];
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

create table public.chapter_practice_reminders (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  batch_id uuid not null,
  chapter_id uuid not null,
  subject_id uuid not null,
  staff_id uuid not null,
  activity text not null check (activity in ('Problem Solving', 'Activity', 'Class Test')),
  due_on date not null,
  created_at timestamptz not null default now(),
  unique (institution_id, batch_id, chapter_id, activity),
  foreign key (batch_id, institution_id) references public.batches(id, institution_id) on delete cascade,
  foreign key (chapter_id, institution_id) references public.chapters(id, institution_id) on delete cascade
);

create index chapter_practice_reminders_log on public.chapter_practice_reminders (institution_id, created_at desc);
alter table public.chapter_practice_reminders enable row level security;
revoke all on public.chapter_practice_reminders from public, anon, authenticated;
grant select on public.chapter_practice_reminders to authenticated;
create policy admin_read_chapter_practice_reminders on public.chapter_practice_reminders for select to authenticated
  using (institution_id = (select public.actor_institution()) and (select public.actor_admin()));

create function public.send_chapter_practice_reminders(p_run_at timestamptz, p_session_id uuid default null)
returns integer language sql security definer set search_path = '' as $$
  with saved_session as (
    select session.id, session.institution_id, assignment.batch_id, assignment.subject_id, session.practice_entries
    from public.class_sessions session
    join public.staff_assignments assignment on (assignment.id, assignment.institution_id)
      = (session.staff_assignment_id, session.institution_id)
    where session.id = p_session_id and session.status = 'completed'
  ), saved_chapters as (
    select topic.chapter_id
    from saved_session session
    join public.session_topics taught on (taught.session_id, taught.institution_id) = (session.id, session.institution_id)
    join public.topics topic on (topic.id, topic.institution_id) = (taught.topic_id, taught.institution_id)
    union
    select topic.chapter_id
    from saved_session session
    join public.session_subtopics taught on (taught.session_id, taught.institution_id) = (session.id, session.institution_id)
    join public.subtopics subtopic on (subtopic.id, subtopic.institution_id) = (taught.subtopic_id, taught.institution_id)
    join public.topics topic on (topic.id, topic.institution_id) = (subtopic.topic_id, subtopic.institution_id)
    union
    select entry.chapter_id
    from saved_session session
    cross join lateral jsonb_to_recordset(session.practice_entries) entry(chapter_id uuid)
  ), institution_days as (
    select institution.id,
      (p_run_at at time zone coalesce(settings.timezone, 'Asia/Kolkata'))::date as today
    from public.institutions institution
    left join public.institution_settings settings on settings.institution_id = institution.id
  ), active_scopes as (
    select distinct assignment.institution_id, assignment.batch_id, assignment.subject_id,
      curriculum.id as curriculum_id, day.today
    from public.staff_assignments assignment
    join public.staff staff on (staff.id, staff.institution_id) = (assignment.staff_id, assignment.institution_id) and staff.active
    join public.batches batch on (batch.id, batch.institution_id) = (assignment.batch_id, assignment.institution_id)
    join institution_days day on day.id = batch.institution_id
    join public.syllabi curriculum on (curriculum.institution_id, curriculum.class_id, curriculum.academic_year_id, curriculum.subject_id)
      = (batch.institution_id, batch.class_id, batch.academic_year_id, assignment.subject_id)
    where assignment.active and (
      p_session_id is null or (assignment.institution_id, assignment.batch_id, assignment.subject_id)
        in (select session.institution_id, session.batch_id, session.subject_id from saved_session session)
    )
  ), assignments as (
    select scope.*, assignment.id as assignment_id, assignment.staff_id
    from active_scopes scope
    join public.staff_assignments assignment on (assignment.institution_id, assignment.batch_id, assignment.subject_id)
      = (scope.institution_id, scope.batch_id, scope.subject_id)
  ), sessions as (
    select assignment.institution_id, assignment.batch_id, assignment.subject_id, assignment.staff_id,
      session.id, session.date, session.created_at, session.revision, session.notes, session.practice_entries
    from assignments assignment
    join public.class_sessions session on (session.staff_assignment_id, session.institution_id)
      = (assignment.assignment_id, assignment.institution_id)
    where session.status = 'completed' and session.date <= assignment.today
  ), lesson_events as (
    select assignment.institution_id, assignment.batch_id, assignment.subject_id, assignment.staff_id,
      progress.topic_id, progress.subtopic_id, progress.completed_on as taught_on, progress.updated_at as recorded_at
    from assignments assignment
    join public.topic_progress progress on (progress.staff_assignment_id, progress.institution_id)
      = (assignment.assignment_id, assignment.institution_id)
    where progress.status = 'completed' and progress.completed_on <= assignment.today
    union all
    select session.institution_id, session.batch_id, session.subject_id, session.staff_id,
      taught.topic_id, null::uuid, session.date, session.created_at
    from sessions session
    join public.session_topics taught on (taught.session_id, taught.institution_id) = (session.id, session.institution_id)
    where not session.revision and not taught.revision and taught.status = 'completed'
    union all
    select session.institution_id, session.batch_id, session.subject_id, session.staff_id,
      subtopic.topic_id, subtopic.id, session.date, session.created_at
    from sessions session
    join public.session_subtopics taught on (taught.session_id, taught.institution_id) = (session.id, session.institution_id)
    join public.subtopics subtopic on (subtopic.id, subtopic.institution_id) = (taught.subtopic_id, taught.institution_id)
    where not session.revision and not taught.revision and taught.status = 'completed'
  ), first_completion as (
    select distinct on (event.institution_id, event.batch_id, event.subject_id, event.topic_id, event.subtopic_id) event.*
    from lesson_events event
    order by event.institution_id, event.batch_id, event.subject_id, event.topic_id, event.subtopic_id,
      event.taught_on, event.recorded_at, event.staff_id
  ), completed_chapters as (
    select scope.institution_id, scope.batch_id, scope.subject_id, chapter.id as chapter_id, scope.today,
      max(event.taught_on) as completed_on,
      (array_agg(event.staff_id order by event.taught_on desc, event.recorded_at desc, event.staff_id))[1] as completed_by
    from active_scopes scope
    join public.chapters chapter on (chapter.syllabus_id, chapter.institution_id) = (scope.curriculum_id, scope.institution_id)
    join public.topics topic on (topic.chapter_id, topic.institution_id) = (chapter.id, chapter.institution_id)
    left join public.subtopics subtopic on (subtopic.topic_id, subtopic.institution_id) = (topic.id, topic.institution_id)
    left join first_completion event
      on (event.institution_id, event.batch_id, event.subject_id, event.topic_id) = (scope.institution_id, scope.batch_id, scope.subject_id, topic.id)
      and event.subtopic_id is not distinct from subtopic.id
    where p_session_id is null or chapter.id in (select chapter_id from saved_chapters)
    group by scope.institution_id, scope.batch_id, scope.subject_id, chapter.id, scope.today
    having count(event.taught_on) = count(*)
  ), legacy_practice as (
    select session.*, chapter_links.chapter_ids[1] as chapter_id
    from sessions session
    cross join lateral (
      select array_agg(distinct topic.chapter_id) as chapter_ids
      from public.topics topic
      where topic.institution_id = session.institution_id and (
        exists (select 1 from public.session_topics t where t.session_id = session.id and t.topic_id = topic.id)
        or exists (
          select 1 from public.session_subtopics s
          join public.subtopics subtopic on subtopic.id = s.subtopic_id
          where s.session_id = session.id and subtopic.topic_id = topic.id
        )
      )
    ) chapter_links
    where session.practice_entries is null and session.notes ilike '%Practice Mode:%'
      and cardinality(chapter_links.chapter_ids) = 1
  ), practice as (
    select session.institution_id, session.batch_id, session.subject_id, entry.chapter_id, session.date,
      lower(activity.name) as activity
    from sessions session
    cross join lateral jsonb_to_recordset(session.practice_entries) entry(chapter_id uuid, activities text[])
    cross join lateral unnest(entry.activities) activity(name)
    union all
    select session.institution_id, session.batch_id, session.subject_id, session.chapter_id, session.date,
      lower(btrim(activity.name))
    from legacy_practice session
    cross join lateral regexp_split_to_table(
      substring(session.notes from '(?i)(?:^| — )Practice Mode:[[:space:]]*([^—]+)'), ','
    ) activity(name)
  ), chapter_practice as (
    select chapter.*, scope_practice.solving, scope_practice.activities, scope_practice.tests
    from completed_chapters chapter
    cross join lateral (
      select min(practice.date) filter (where practice.activity = 'problem solving') as solving,
        array_agg(practice.date) filter (where practice.activity = 'activity') as activities,
        array_agg(practice.date) filter (where practice.activity = 'class test') as tests
      from practice
      where (practice.institution_id, practice.batch_id, practice.subject_id, practice.chapter_id)
        = (chapter.institution_id, chapter.batch_id, chapter.subject_id, chapter.chapter_id)
        and practice.date >= chapter.completed_on
    ) scope_practice
  ), pending as (
    select practice.*, recipient.staff_id,
      case when practice.solving is null then 'Problem Solving'
           when activity.on_date is null then 'Activity'
           else 'Class Test' end as activity,
      case when practice.solving is null then practice.completed_on
           when activity.on_date is null then practice.solving + 2
           else activity.on_date end as due_on
    from chapter_practice practice
    cross join lateral (
      select min(on_date) as on_date from unnest(practice.activities) dates(on_date)
      where on_date >= practice.solving
    ) activity
    cross join lateral (
      select assignment.staff_id
      from public.staff_assignments assignment
      join public.staff staff on (staff.id, staff.institution_id) = (assignment.staff_id, assignment.institution_id)
      where (assignment.institution_id, assignment.batch_id, assignment.subject_id)
        = (practice.institution_id, practice.batch_id, practice.subject_id)
        and assignment.active and staff.active
        and not exists (
          select 1 from public.psychologist_profiles profile
          where (profile.staff_id, profile.institution_id) = (staff.id, staff.institution_id)
        )
      order by (assignment.staff_id = practice.completed_by) desc, assignment.created_at, assignment.id
      limit 1
    ) recipient
    where not exists (select 1 from unnest(practice.tests) dates(on_date) where on_date >= activity.on_date)
  ), claimed as (
    insert into public.chapter_practice_reminders (institution_id, batch_id, chapter_id, subject_id, staff_id, activity, due_on)
    select institution_id, batch_id, chapter_id, subject_id, staff_id, activity, due_on
    from pending where due_on <= today
    order by institution_id, batch_id, chapter_id, activity
    on conflict (institution_id, batch_id, chapter_id, activity) do nothing
    returning *
  ), messages as (
    insert into public.notifications (
      id, institution_id, title, body, staff_message_audience, staff_message_sender, staff_message_recipient_count
    )
    select claimed.id, claimed.institution_id,
      'Chapter practice reminder · ' || claimed.activity,
      format('Next step for %s (%s, %s, %s) is %s. Record it for this chapter in Attendance → Practice Mode when conducted.',
        chapter.name, subject.name, class.name, batch.name, claimed.activity),
      'selected_staff', 'Chapter Practice Agent', 1
    from claimed
    join public.chapters chapter on chapter.id = claimed.chapter_id
    join public.subjects subject on subject.id = claimed.subject_id
    join public.batches batch on batch.id = claimed.batch_id
    join public.classes class on class.id = batch.class_id
    returning id, institution_id
  ), recipients as (
    insert into public.notification_staff_recipients (notification_id, institution_id, staff_id)
    select messages.id, messages.institution_id, claimed.staff_id
    from messages join claimed on claimed.id = messages.id
    returning 1
  )
  select count(*)::integer from recipients;
$$;

revoke all on function public.send_chapter_practice_reminders(timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.send_chapter_practice_reminders(timestamptz, uuid) to service_role;

commit;
