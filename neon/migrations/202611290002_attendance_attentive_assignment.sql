-- Migration: Add attentive and assignment_submitted to attendance_records and update record_class_session

ALTER TABLE public.attendance_records 
ADD COLUMN IF NOT EXISTS attentive boolean NOT NULL DEFAULT false;

ALTER TABLE public.attendance_records 
ADD COLUMN IF NOT EXISTS assignment_submitted boolean NOT NULL DEFAULT false;

GRANT SELECT ON public.attendance_records TO authenticated;
GRANT SELECT(attentive, assignment_submitted) ON public.attendance_records TO authenticated;

CREATE OR REPLACE FUNCTION public.record_class_session(p_session jsonb, p_topics uuid[], p_subtopics uuid[], p_roster jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare
  sid uuid; a public.staff_assignments; existing public.class_sessions; scheduled public.timetable_entries;
  inst uuid:=public.actor_institution(); topic uuid; subtopic uuid; parent uuid; roster jsonb; eligible int;
  day date:=(p_session->>'date')::date; request uuid:=(p_session->>'request_id')::uuid;
  scheduled_id uuid:=(p_session->>'timetable_id')::uuid; staff_assignment uuid:=(p_session->>'staff_assignment_id')::uuid;
  state text:=p_session->>'status'; is_revision boolean:=coalesce((p_session->>'revision')::boolean,false);
  started_at timestamptz:=(p_session->>'actual_start')::timestamptz; ended_at timestamptz:=(p_session->>'actual_end')::timestamptz;
  is_attentive boolean; is_assignment_submitted boolean;
begin
  if inst is null or not public.actor_permission('record_sessions') or not public.can_teach(staff_assignment) or state is null or state not in ('draft','completed') or request is null then
    raise exception 'This teaching assignment is unavailable';
  end if;
  if jsonb_typeof(p_roster) is distinct from 'array' or jsonb_array_length(p_roster)>2000 or cardinality(p_topics)>500 or cardinality(p_subtopics)>500 then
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

  -- Ensure student enrollments exist for all roster students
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

  delete from public.session_topics where session_id=sid;
  delete from public.session_subtopics where session_id=sid;
  foreach topic in array coalesce(p_topics,array[]::uuid[]) loop
    if not public.teachable_topic(a.id,topic) then raise exception 'A selected topic is outside this assignment'; end if;
    insert into public.session_topics(institution_id,session_id,topic_id,revision) values(inst,sid,topic,is_revision) on conflict do nothing;
    if state='completed' and not is_revision then
      insert into public.topic_progress(institution_id,staff_assignment_id,topic_id,completion,status,actual_starts_on,completed_on)
        values(inst,a.id,topic,100,'completed',day,day)
        on conflict(staff_assignment_id,topic_id,subtopic_id) do update set completion=100,status='completed',
          completed_on=coalesce(public.topic_progress.completed_on,excluded.completed_on);
    end if;
  end loop;
  foreach subtopic in array coalesce(p_subtopics,array[]::uuid[]) loop
    select topic_id into parent from public.subtopics where id=subtopic;
    if parent is null or not public.teachable_topic(a.id,parent) then raise exception 'A selected subtopic is outside this assignment'; end if;
    insert into public.session_subtopics(institution_id,session_id,subtopic_id,revision) values(inst,sid,subtopic,is_revision) on conflict do nothing;
    if state='completed' and not is_revision then
      insert into public.topic_progress(institution_id,staff_assignment_id,topic_id,subtopic_id,completion,status,actual_starts_on,completed_on)
        values(inst,a.id,parent,subtopic,100,'completed',day,day)
        on conflict(staff_assignment_id,topic_id,subtopic_id) do update set completion=100,status='completed',
          completed_on=coalesce(public.topic_progress.completed_on,excluded.completed_on);
    end if;
  end loop;

  if state='draft' then
    delete from public.attendance_records where session_id=sid;
    delete from public.student_observations where session_id=sid;
  end if;

  for roster in select value from jsonb_array_elements(p_roster) loop
    is_attentive := coalesce((roster->>'attentive')::boolean, (roster->>'attentiveness') in ('highly_attentive','attentive'), false);
    is_assignment_submitted := coalesce((roster->>'assignment_submitted')::boolean, (roster->>'completed_classwork')::boolean, false);
    if roster->>'status' is not null then
      insert into public.attendance_records(institution_id,session_id,student_id,status,remarks,attentive,assignment_submitted)
      values(inst,sid,(roster->>'student_id')::uuid,roster->>'status',roster->>'remarks',is_attentive,is_assignment_submitted)
      on conflict(session_id,student_id) do update set status=excluded.status,remarks=excluded.remarks,
        attentive=excluded.attentive,assignment_submitted=excluded.assignment_submitted;
    elsif state='completed' then
      raise exception 'Every student needs an attendance status';
    end if;
    insert into public.student_observations(institution_id,session_id,student_id,attentiveness,participation,understanding,completed_classwork,needs_support,follow_up,remarks)
      values(inst,sid,(roster->>'student_id')::uuid,
        coalesce(roster->>'attentiveness', case when is_attentive then 'attentive' else 'not_observed' end),
        roster->>'participation',roster->>'understanding',
        is_assignment_submitted,coalesce((roster->>'needs_support')::boolean,false),
        coalesce((roster->>'follow_up')::boolean,false),roster->>'observation')
      on conflict(session_id,student_id) do update set attentiveness=excluded.attentiveness,
        participation=excluded.participation,understanding=excluded.understanding,
        completed_classwork=excluded.completed_classwork,needs_support=excluded.needs_support,
        follow_up=excluded.follow_up,remarks=excluded.remarks;
  end loop;
  return sid;
end;
$$;
