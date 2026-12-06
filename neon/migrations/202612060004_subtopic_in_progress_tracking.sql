begin;

alter table public.session_topics
  add column if not exists status text not null default 'completed'
  check (status in ('completed', 'in_progress'));

alter table public.session_subtopics
  add column if not exists status text not null default 'completed'
  check (status in ('completed', 'in_progress'));

-- Re-evaluate existing topic_progress rows where a topic has subtopics so a topic
-- is marked completed only when all of its subtopics are completed.
with topic_sub_counts as (
  select
    tp.institution_id,
    tp.staff_assignment_id,
    tp.topic_id,
    count(st.id) as total_subtopics,
    count(subp.id) filter (where subp.status = 'completed') as done_subtopics,
    count(subp.id) filter (where subp.status in ('completed', 'in_progress')) as started_subtopics
  from public.topic_progress tp
  join public.subtopics st on st.topic_id = tp.topic_id
  left join public.topic_progress subp
    on subp.staff_assignment_id = tp.staff_assignment_id
   and subp.topic_id = tp.topic_id
   and subp.subtopic_id = st.id
  where tp.subtopic_id is null
  group by tp.institution_id, tp.staff_assignment_id, tp.topic_id
)
update public.topic_progress tp
set
  status = case
    when tsc.done_subtopics >= tsc.total_subtopics then 'completed'
    when tsc.started_subtopics > 0 then 'in_progress'
    else 'not_started'
  end,
  completion = case
    when tsc.done_subtopics >= tsc.total_subtopics then 100
    when tsc.started_subtopics > 0 then least(99, greatest(10, round((tsc.done_subtopics::numeric / tsc.total_subtopics) * 100)))
    else 0
  end,
  completed_on = case
    when tsc.done_subtopics >= tsc.total_subtopics then tp.completed_on
    else null
  end
from topic_sub_counts tsc
where tp.subtopic_id is null
  and tp.staff_assignment_id = tsc.staff_assignment_id
  and tp.topic_id = tsc.topic_id
  and tsc.total_subtopics > 0;

drop function if exists public.record_class_session(jsonb, uuid[], uuid[], jsonb);

create or replace function public.record_class_session(
  p_session jsonb,
  p_topics uuid[],
  p_subtopics uuid[],
  p_roster jsonb,
  p_in_progress_subtopics uuid[] default array[]::uuid[]
)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  sid uuid;
  a public.staff_assignments;
  existing public.class_sessions;
  scheduled public.timetable_entries;
  inst uuid := public.actor_institution();
  topic uuid;
  subtopic uuid;
  parent uuid;
  roster jsonb;
  eligible int;
  day date := (p_session->>'date')::date;
  request uuid := (p_session->>'request_id')::uuid;
  scheduled_id uuid := (p_session->>'timetable_id')::uuid;
  staff_assignment uuid := (p_session->>'staff_assignment_id')::uuid;
  state text := p_session->>'status';
  is_revision boolean := coalesce((p_session->>'revision')::boolean, false);
  started_at timestamptz := (p_session->>'actual_start')::timestamptz;
  ended_at timestamptz := (p_session->>'actual_end')::timestamptz;
  v_in_progress uuid[];
  v_affected_subtopics uuid[] := array[]::uuid[];
  v_affected_topics uuid[] := array[]::uuid[];
  v_touched_topics uuid[] := array[]::uuid[];
  v_child_count int;
  v_done_count int;
  v_prog_count int;
  v_has_completed boolean;
  v_has_in_progress boolean;
  v_min_day date;
  v_max_day date;
begin
  if inst is null or not public.actor_permission('record_sessions') or not public.can_teach(staff_assignment) or state is null or state not in ('draft','completed') or request is null then
    raise exception 'This teaching assignment is unavailable';
  end if;
  if jsonb_typeof(p_roster) is distinct from 'array' or jsonb_array_length(p_roster)>2000 or cardinality(p_topics)>500 or cardinality(p_subtopics)>500 or coalesce(cardinality(p_in_progress_subtopics),0)>500 then
    raise exception 'Invalid roster or topic list';
  end if;
  select * into a from public.staff_assignments where id=staff_assignment;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(scheduled_id,request)::text,13));
  if scheduled_id is not null then
    select * into scheduled from public.timetable_entries where id=scheduled_id for update;
    if scheduled.id is null or scheduled.staff_assignment_id<>a.id or scheduled.status='cancelled' or
      day<>(scheduled.starts_at at time zone coalesce((select timezone from public.institution_settings where institution_id=inst),'Asia/Kolkata'))::date then
      raise exception 'The timetable entry is unavailable';
    end if;
  end if;
  select * into existing from public.class_sessions
    where request_id=request or (scheduled_id is not null and timetable_id=scheduled_id) for update;
  if existing.id is not null and (existing.institution_id<>inst or existing.staff_assignment_id<>a.id or
    (existing.status='completed' and (state<>'completed' or existing.date<>day or existing.request_id<>request))) then
    raise exception 'The session has already been submitted or has a different assignment';
  end if;
  if existing.id is null then
    insert into public.class_sessions(institution_id,staff_assignment_id,timetable_id,date,duration_minutes,status,notes,revision,request_id,actual_start,actual_end)
    values(inst,a.id,scheduled_id,day,coalesce((p_session->>'duration_minutes')::int,45),state,p_session->>'notes',is_revision,request,started_at,ended_at) returning id into sid;
  else
    sid:=existing.id;
    update public.class_sessions set duration_minutes=coalesce((p_session->>'duration_minutes')::int,45),status=state,date=day,
      notes=p_session->>'notes',revision=is_revision,actual_start=started_at,
      actual_end=ended_at where id=sid;
  end if;

  for roster in select value from jsonb_array_elements(p_roster) loop
    insert into public.student_enrollments(institution_id,student_id,batch_id,starts_on)
      values(inst,(roster->>'student_id')::uuid,a.batch_id,day)
      on conflict do nothing;
  end loop;

  if state='completed' then
    select count(distinct student_id) into eligible from public.student_enrollments e
      where e.batch_id=a.batch_id and e.starts_on<=day and (e.ends_on is null or e.ends_on>=day);
    if eligible=0 then
      select count(distinct s.id) into eligible from public.students s
        where s.institution_id=inst and s.batch_id=a.batch_id and s.active;
    end if;
    if eligible<>jsonb_array_length(p_roster) or eligible<>(select count(distinct value->>'student_id') from jsonb_array_elements(p_roster)) then
      raise exception 'Record an attendance status for every eligible student';
    end if;
  end if;

  -- Capture previously linked topics and subtopics so edits recalculate topic_progress accurately
  select coalesce(array_agg(distinct ss.subtopic_id), array[]::uuid[])
    into v_affected_subtopics
  from public.session_subtopics ss where ss.session_id = sid;

  select coalesce(array_agg(distinct st.topic_id), array[]::uuid[])
    into v_affected_topics
  from public.session_topics st where st.session_id = sid;

  select coalesce(array_agg(distinct val), array[]::uuid[])
    into v_in_progress
  from unnest(coalesce(p_in_progress_subtopics, array[]::uuid[])) as val
  where not (val = any(coalesce(p_subtopics, array[]::uuid[])));

  delete from public.session_topics where session_id = sid;
  delete from public.session_subtopics where session_id = sid;

  -- Insert completed subtopics for this session
  foreach subtopic in array coalesce(p_subtopics, array[]::uuid[]) loop
    select topic_id into parent from public.subtopics where id = subtopic;
    if parent is null or not public.teachable_topic(a.id, parent) then
      raise exception 'A selected subtopic is outside this assignment';
    end if;
    insert into public.session_subtopics(institution_id, session_id, subtopic_id, revision, status)
      values (inst, sid, subtopic, is_revision, 'completed')
      on conflict (session_id, subtopic_id) do update set status = 'completed', revision = excluded.revision;
    v_affected_subtopics := array_append(v_affected_subtopics, subtopic);
    v_affected_topics := array_append(v_affected_topics, parent);
    v_touched_topics := array_append(v_touched_topics, parent);
  end loop;

  -- Insert in-progress subtopics for this session
  foreach subtopic in array coalesce(v_in_progress, array[]::uuid[]) loop
    select topic_id into parent from public.subtopics where id = subtopic;
    if parent is null or not public.teachable_topic(a.id, parent) then
      raise exception 'A selected subtopic is outside this assignment';
    end if;
    insert into public.session_subtopics(institution_id, session_id, subtopic_id, revision, status)
      values (inst, sid, subtopic, is_revision, 'in_progress')
      on conflict (session_id, subtopic_id) do update set status = 'in_progress', revision = excluded.revision;
    v_affected_subtopics := array_append(v_affected_subtopics, subtopic);
    v_affected_topics := array_append(v_affected_topics, parent);
    v_touched_topics := array_append(v_touched_topics, parent);
  end loop;

  -- Process explicitly selected topics (topics with no subtopics are directly completed;
  -- topics with subtopics derive their completion strictly from child subtopics)
  foreach topic in array coalesce(p_topics, array[]::uuid[]) loop
    if not public.teachable_topic(a.id, topic) then
      raise exception 'A selected topic is outside this assignment';
    end if;
    select count(*) into v_child_count from public.subtopics where topic_id = topic;
    v_affected_topics := array_append(v_affected_topics, topic);
    v_touched_topics := array_append(v_touched_topics, topic);
    if v_child_count = 0 then
      insert into public.session_topics(institution_id, session_id, topic_id, revision, status)
        values (inst, sid, topic, is_revision, 'completed')
        on conflict (session_id, topic_id) do update set status = 'completed', revision = excluded.revision;
    end if;
  end loop;

  if state = 'completed' and not is_revision then
    -- Recompute progress for every affected subtopic
    for subtopic in select distinct unnest(v_affected_subtopics) loop
      select topic_id into parent from public.subtopics where id = subtopic;
      if parent is null then continue; end if;
      v_affected_topics := array_append(v_affected_topics, parent);

      select
        coalesce(bool_or(ss.status = 'completed'), false),
        coalesce(bool_or(ss.status = 'in_progress'), false),
        min(cs.date),
        max(cs.date) filter (where ss.status = 'completed')
      into v_has_completed, v_has_in_progress, v_min_day, v_max_day
      from public.session_subtopics ss
      join public.class_sessions cs on cs.id = ss.session_id
      where cs.staff_assignment_id = a.id
        and cs.status = 'completed'
        and not cs.revision
        and ss.subtopic_id = subtopic;

      if v_has_completed then
        insert into public.topic_progress(institution_id, staff_assignment_id, topic_id, subtopic_id, completion, status, actual_starts_on, completed_on)
        values (inst, a.id, parent, subtopic, 100, 'completed', coalesce(v_min_day, day), coalesce(v_max_day, day))
        on conflict (staff_assignment_id, topic_id, subtopic_id) do update
          set completion = 100,
              status = 'completed',
              actual_starts_on = coalesce(public.topic_progress.actual_starts_on, excluded.actual_starts_on),
              completed_on = coalesce(excluded.completed_on, public.topic_progress.completed_on);
      elsif v_has_in_progress then
        insert into public.topic_progress(institution_id, staff_assignment_id, topic_id, subtopic_id, completion, status, actual_starts_on, completed_on)
        values (inst, a.id, parent, subtopic, 50, 'in_progress', coalesce(v_min_day, day), null)
        on conflict (staff_assignment_id, topic_id, subtopic_id) do update
          set completion = 50,
              status = 'in_progress',
              actual_starts_on = coalesce(public.topic_progress.actual_starts_on, excluded.actual_starts_on),
              completed_on = null;
      else
        delete from public.topic_progress
        where staff_assignment_id = a.id and topic_id = parent and subtopic_id = subtopic;
      end if;
    end loop;

    -- Recompute progress & session_topics status for every affected topic
    for topic in select distinct unnest(v_affected_topics) loop
      select count(*) into v_child_count from public.subtopics where topic_id = topic;
      if v_child_count > 0 then
        select
          count(*) filter (where tp.status = 'completed'),
          count(*) filter (where tp.status = 'in_progress')
        into v_done_count, v_prog_count
        from public.subtopics st
        left join public.topic_progress tp
          on tp.staff_assignment_id = a.id and tp.topic_id = topic and tp.subtopic_id = st.id
        where st.topic_id = topic;

        if v_done_count >= v_child_count then
          insert into public.topic_progress(institution_id, staff_assignment_id, topic_id, subtopic_id, completion, status, actual_starts_on, completed_on)
          values (inst, a.id, topic, null, 100, 'completed', day, day)
          on conflict (staff_assignment_id, topic_id, subtopic_id) do update
            set completion = 100,
                status = 'completed',
                completed_on = coalesce(public.topic_progress.completed_on, excluded.completed_on);

          if topic = any(v_touched_topics) then
            insert into public.session_topics(institution_id, session_id, topic_id, revision, status)
            values (inst, sid, topic, is_revision, 'completed')
            on conflict (session_id, topic_id) do update set status = 'completed', revision = excluded.revision;
          end if;
        elsif v_done_count > 0 or v_prog_count > 0 then
          insert into public.topic_progress(institution_id, staff_assignment_id, topic_id, subtopic_id, completion, status, actual_starts_on, completed_on)
          values (inst, a.id, topic, null, least(99, greatest(10, round(((v_done_count + v_prog_count * 0.5) / v_child_count) * 100))), 'in_progress', day, null)
          on conflict (staff_assignment_id, topic_id, subtopic_id) do update
            set completion = least(99, greatest(10, round(((v_done_count + v_prog_count * 0.5) / v_child_count) * 100))),
                status = 'in_progress',
                actual_starts_on = coalesce(public.topic_progress.actual_starts_on, day),
                completed_on = null;

          if topic = any(v_touched_topics) then
            insert into public.session_topics(institution_id, session_id, topic_id, revision, status)
            values (inst, sid, topic, is_revision, 'in_progress')
            on conflict (session_id, topic_id) do update set status = 'in_progress', revision = excluded.revision;
          end if;
        else
          delete from public.topic_progress
          where staff_assignment_id = a.id and topic_id = topic and subtopic_id is null;
        end if;
      else
        select exists (
          select 1 from public.session_topics st
          join public.class_sessions cs on cs.id = st.session_id
          where cs.staff_assignment_id = a.id and cs.status = 'completed' and not cs.revision and st.topic_id = topic and st.status = 'completed'
        ) into v_has_completed;

        if v_has_completed then
          insert into public.topic_progress(institution_id, staff_assignment_id, topic_id, subtopic_id, completion, status, actual_starts_on, completed_on)
          values (inst, a.id, topic, null, 100, 'completed', day, day)
          on conflict (staff_assignment_id, topic_id, subtopic_id) do update
            set completion = 100,
                status = 'completed',
                completed_on = coalesce(public.topic_progress.completed_on, excluded.completed_on);
        else
          delete from public.topic_progress
          where staff_assignment_id = a.id and topic_id = topic and subtopic_id is null;
        end if;
      end if;
    end loop;
  end if;

  if state='draft' then
    delete from public.attendance_records where session_id=sid;
    delete from public.student_observations where session_id=sid;
  end if;

  for roster in select value from jsonb_array_elements(p_roster) loop
    if roster->>'status' is not null then
      insert into public.attendance_records(institution_id,session_id,student_id,status,remarks)
      values(inst,sid,(roster->>'student_id')::uuid,roster->>'status',roster->>'remarks')
      on conflict(session_id,student_id) do update set status=excluded.status,remarks=excluded.remarks
      where (public.attendance_records.status,public.attendance_records.remarks) is distinct from (excluded.status,excluded.remarks);
    elsif state='completed' then
      raise exception 'Every student needs an attendance status';
    end if;
    insert into public.student_observations(institution_id,session_id,student_id,attentiveness,participation,understanding,completed_classwork,needs_support,follow_up,remarks)
      values(inst,sid,(roster->>'student_id')::uuid,roster->>'attentiveness',roster->>'participation',roster->>'understanding',
        coalesce((roster->>'completed_classwork')::boolean,false),coalesce((roster->>'needs_support')::boolean,false),
        coalesce((roster->>'follow_up')::boolean,false),roster->>'observation')
      on conflict(session_id,student_id) do update set attentiveness=excluded.attentiveness,participation=excluded.participation,
        understanding=excluded.understanding,completed_classwork=excluded.completed_classwork,needs_support=excluded.needs_support,
        follow_up=excluded.follow_up,remarks=excluded.remarks;
  end loop;

  return sid;
end;
$$;

grant execute on function public.record_class_session(jsonb, uuid[], uuid[], jsonb, uuid[]) to authenticated, service_role;

commit;
