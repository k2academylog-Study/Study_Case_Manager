-- Neon Setup part3.sql — Run in order (part1 -> part5) in Neon SQL Editor.

-- =============================================================================
-- Migration: 202611270007_files.sql
-- =============================================================================
begin;
create function public.record_file_path(p_type text,p_id uuid) returns text
language plpgsql stable security definer set search_path='' as $$
declare result text; site uuid:=public.actor_institution();
begin
  if site is null then return null; end if;
  case p_type
    when 'student' then
      if public.actor_admin() then select photo_path into result from public.students where institution_id=site and id=p_id; end if;
    when 'staff' then
      if public.actor_admin() or p_id=public.actor_staff() then select photo_path into result from public.staff where institution_id=site and id=p_id; end if;
    when 'assignment' then
      select attachment_path into result from public.assignments where institution_id=site and id=p_id and public.can_teach(staff_assignment_id);
    when 'institution' then
      if public.actor_admin() then select logo_path into result from public.institution_settings where institution_id=site and id=p_id; end if;
    else return null;
  end case;
  return result;
end $$;
revoke all on function public.record_file_path(text,uuid) from public,anon;
grant execute on function public.record_file_path(text,uuid) to authenticated;

create function public.can_upload_assignment(name text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare folders text[]:=storage.foldername(name);
begin
  if folders[1] is distinct from public.actor_institution()::text or folders[2] is distinct from 'assignment' or
    folders[3] is null or folders[3] !~ '^[a-fA-F0-9-]{36}$' or not public.actor_permission('assignments') then return false; end if;
  return exists(select 1 from public.assignments a where a.id=folders[3]::uuid and public.can_teach(a.staff_assignment_id));
exception when invalid_text_representation then return false;
end $$;
revoke all on function public.can_upload_assignment(text) from public,anon;
grant execute on function public.can_upload_assignment(text) to authenticated;
create policy staff_assignment_upload on storage.objects for insert to authenticated with check (
  bucket_id='academic-files' and public.can_upload_assignment(name));
create policy staff_assignment_files on storage.objects for select to authenticated using (
  bucket_id='academic-files' and (storage.foldername(name))[1]=(select public.actor_institution())::text
  and (storage.foldername(name))[2]='assignment' and exists (
    select 1 from public.assignments a where a.attachment_path=storage.objects.name and public.can_teach(a.staff_assignment_id)));
create policy staff_profile_photo on storage.objects for select to authenticated using (
  bucket_id='academic-files' and (storage.foldername(name))[1]=(select public.actor_institution())::text
  and (storage.foldername(name))[2]='staff' and exists (
    select 1 from public.staff s where s.id=(select public.actor_staff()) and s.photo_path=storage.objects.name));
create policy staff_unlinked_file_cleanup on storage.objects for delete to authenticated using (
  bucket_id='academic-files' and public.can_upload_assignment(name)
  and not exists(select 1 from public.assignments a where a.attachment_path=storage.objects.name));

create function public.set_record_file(p_type text,p_id uuid,p_path text) returns boolean
language plpgsql security definer set search_path='' as $$
declare site uuid:=public.actor_institution(); saved uuid;
begin
  if site is null or p_path not like site::text||'/'||p_type||'/'||p_id::text||'/%' then return false; end if;
  if not exists(select 1 from storage.objects where bucket_id='academic-files' and name=p_path) then return false; end if;
  if p_type='assignment' and public.actor_permission('assignments') then
    update public.assignments set attachment_path=p_path where id=p_id and institution_id=site and public.can_teach(staff_assignment_id) returning id into saved;
  elsif public.actor_admin() then
    case p_type
      when 'student' then update public.students set photo_path=p_path where id=p_id and institution_id=site returning id into saved;
      when 'staff' then update public.staff set photo_path=p_path where id=p_id and institution_id=site returning id into saved;
      when 'institution' then update public.institution_settings set logo_path=p_path where id=p_id and institution_id=site returning id into saved;
      else return false;
    end case;
  end if;
  return saved is not null;
end $$;
revoke all on function public.set_record_file(text,uuid,text) from public,anon;
grant execute on function public.set_record_file(text,uuid,text) to authenticated;
commit;

-- =============================================================================
-- Migration: 202611270008_file_scope.sql
-- =============================================================================
begin;
alter table public.assignments add constraint assignment_attachment_path check (
  attachment_path is null or attachment_path like institution_id::text||'/assignment/'||id::text||'/%');
alter table public.staff add constraint staff_photo_path check (
  photo_path is null or photo_path like institution_id::text||'/staff/'||id::text||'/%');
alter table public.students add constraint student_photo_path check (
  photo_path is null or photo_path like institution_id::text||'/student/'||id::text||'/%');
alter table public.institution_settings add constraint institution_logo_scope check (
  logo_path is null or logo_path like institution_id::text||'/institution/'||id::text||'/%');
commit;

-- =============================================================================
-- Migration: 202611270009_api_limits.sql
-- =============================================================================
begin;
create table public.api_rate_limits(
  user_id uuid not null references auth.users(id) on delete cascade,
  route text not null,
  window_start timestamptz not null,
  requests integer not null,
  primary key(user_id,route,window_start)
);
create index api_rate_limits_retention on public.api_rate_limits(window_start);
alter table public.api_rate_limits enable row level security;
revoke all on public.api_rate_limits from public,anon,authenticated;
create function public.consume_api_quota(p_route text) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  slot timestamptz:=date_trunc('minute',clock_timestamp());
  cap int:=case p_route when 'academic' then 45 when 'files' then 10 when 'reports' then 8 when 'agent_write' then 30 when 'provider_check' then 4 end;
  count int;
begin
  if actor is null or cap is null or public.actor_institution() is null then return false; end if;
  if random()<0.02 then delete from public.api_rate_limits where window_start<slot-interval '1 day'; end if;
  insert into public.api_rate_limits(user_id,route,window_start,requests)
    values(actor,p_route,slot,1) on conflict(user_id,route,window_start) do update
    set requests=public.api_rate_limits.requests+1 where public.api_rate_limits.requests<cap returning requests into count;
  return count is not null;
end $$;
revoke all on function public.consume_api_quota(text) from public,anon;
grant execute on function public.consume_api_quota(text) to authenticated;
commit;

-- =============================================================================
-- Migration: 202611270010_work_topics.sql
-- =============================================================================
begin;
create function public.validate_work_topic() returns trigger language plpgsql security definer set search_path='' as $$
declare allocation uuid; maximum numeric;
begin
  if tg_table_name='assignment_topics' then
    select staff_assignment_id,max_marks into allocation,maximum from public.assignments where id=new.assignment_id;
  else
    select staff_assignment_id,max_marks into allocation,maximum from public.assessments where id=new.assessment_id;
  end if;
  if new.topic_id is not null and not public.teachable_topic(allocation,new.topic_id) then
    raise exception 'A selected topic is outside the teaching assignment';
  end if;
  if tg_table_name='assessment_questions' then
    if new.max_marks>maximum then raise exception 'Question marks exceed the assessment maximum'; end if;
    if tg_op='UPDATE' and exists(select 1 from public.assessment_question_scores q where q.question_id=old.id) and
       (new.assessment_id,new.topic_id,new.max_marks) is distinct from (old.assessment_id,old.topic_id,old.max_marks) then
      raise exception 'A question with scores keeps its topic and maximum marks';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.validate_work_topic() from public,anon,authenticated;
create trigger assignment_topic_scope before insert or update on public.assignment_topics for each row execute function public.validate_work_topic();
create trigger assessment_topic_scope before insert or update on public.assessment_topics for each row execute function public.validate_work_topic();
create trigger question_topic_scope before insert or update on public.assessment_questions for each row execute function public.validate_work_topic();

create function public.validate_question_score() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.assessment_scores s join public.assessment_questions q on q.assessment_id=s.assessment_id
      where s.id=new.score_id and q.id=new.question_id and s.status='evaluated' and new.marks<=q.max_marks) then
    raise exception 'Check the selected question and its mark maximum';
  end if;
  return new;
end $$;
revoke all on function public.validate_question_score() from public,anon,authenticated;
create trigger question_score_scope before insert or update on public.assessment_question_scores for each row execute function public.validate_question_score();

create function public.save_work_topics(p_kind text,p_parent uuid,p_topics uuid[],p_questions jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare site uuid:=public.actor_institution(); allocation uuid; topic uuid; maximum numeric; question jsonb;
begin
  if p_kind='assignments' then
    select staff_assignment_id into allocation from public.assignments where institution_id=site and id=p_parent for update;
  elsif p_kind='assessments' then
    select staff_assignment_id,max_marks into allocation,maximum from public.assessments where institution_id=site and id=p_parent for update;
  else return false;
  end if;
  if allocation is null or not public.can_teach(allocation) or not public.actor_permission(p_kind) then
    raise exception 'This academic record is unavailable' using errcode='42501';
  end if;
  if coalesce(cardinality(p_topics),0)>250 or jsonb_typeof(p_questions)<>'array' or jsonb_array_length(p_questions)>60 then
    raise exception 'The topic or question list is invalid';
  end if;
  if p_kind='assignments' then
    delete from public.assignment_topics where assignment_id=p_parent;
    foreach topic in array p_topics loop
      insert into public.assignment_topics(institution_id,assignment_id,topic_id) values(site,p_parent,topic) on conflict do nothing;
    end loop;
  else
    if (select coalesce(sum((value->>'max_marks')::numeric),0) from jsonb_array_elements(p_questions))>maximum then
      raise exception 'The mapped questions exceed the assessment maximum';
    end if;
    if (select count(*) from jsonb_array_elements(p_questions))<>(select count(distinct value->>'question_number') from jsonb_array_elements(p_questions)) then
      raise exception 'Use a different number for each question';
    end if;
    delete from public.assessment_topics where assessment_id=p_parent;
    foreach topic in array p_topics loop
      insert into public.assessment_topics(institution_id,assessment_id,topic_id) values(site,p_parent,topic) on conflict do nothing;
    end loop;
    delete from public.assessment_questions q where q.assessment_id=p_parent and not exists(
      select 1 from jsonb_array_elements(p_questions) where (value->>'question_number')::int=q.question_number);
    for question in select value from jsonb_array_elements(p_questions) loop
      insert into public.assessment_questions(institution_id,assessment_id,topic_id,question_number,max_marks)
      values(site,p_parent,(question->>'topic_id')::uuid,(question->>'question_number')::int,(question->>'max_marks')::numeric)
      on conflict(assessment_id,question_number) do update set topic_id=excluded.topic_id,max_marks=excluded.max_marks;
    end loop;
  end if;
  return true;
end $$;
revoke all on function public.save_work_topics(text,uuid,uuid[],jsonb) from public,anon;
grant execute on function public.save_work_topics(text,uuid,uuid[],jsonb) to authenticated;

create function public.save_assessment_roster(p_parent uuid,p_rows jsonb,p_draft boolean)
returns int language plpgsql security definer set search_path='' as $$
declare site uuid:=public.actor_institution(); allocation uuid; input_row jsonb; sid uuid; mapped record;
begin
  select staff_assignment_id into allocation from public.assessments where id=p_parent and institution_id=site for update;
  if allocation is null or not public.can_teach(allocation) or not public.actor_permission('assessments') then
    raise exception 'This assessment is unavailable' using errcode='42501';
  end if;
  if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows) not between 1 and 2000 then
    raise exception 'The assessment roster is invalid';
  end if;
  for input_row in select value from jsonb_array_elements(p_rows) loop
    insert into public.assessment_scores(institution_id,assessment_id,student_id,status,marks,feedback,draft)
    values(site,p_parent,(input_row->>'student_id')::uuid,input_row->>'status',(input_row->>'marks')::numeric,input_row->>'feedback',p_draft)
    on conflict(assessment_id,student_id) do update set status=excluded.status,marks=excluded.marks,feedback=excluded.feedback,draft=excluded.draft
    returning id into sid;
    if input_row->>'status'<>'evaluated' then
      delete from public.assessment_question_scores where score_id=sid;
    elsif jsonb_typeof(input_row->'question_marks')='object' then
      delete from public.assessment_question_scores where score_id=sid;
      for mapped in select key,value from jsonb_each_text(input_row->'question_marks') loop
        if mapped.value is null then continue; end if;
        insert into public.assessment_question_scores(institution_id,score_id,question_id,marks)
        values(site,sid,mapped.key::uuid,mapped.value::numeric);
      end loop;
      if (select sum(marks) from public.assessment_question_scores where score_id=sid)>(input_row->>'marks')::numeric then
        raise exception 'Mapped question marks exceed the student’s total score';
      end if;
    end if;
  end loop;
  return jsonb_array_length(p_rows);
end $$;
revoke all on function public.save_assessment_roster(uuid,jsonb,boolean) from public,anon;
grant execute on function public.save_assessment_roster(uuid,jsonb,boolean) to authenticated;
commit;

-- =============================================================================
-- Migration: 202611270011_agent_privacy.sql
-- =============================================================================
begin;
alter table public.ai_conversations add column access_scope text;
revoke select on public.ai_conversations,public.ai_messages,public.ai_agent_runs from authenticated;
commit;

-- =============================================================================
-- Migration: 202611280001_student_stream.sql
-- =============================================================================
alter table public.students add column if not exists stream text;
grant select(stream) on public.students to authenticated;

create or replace function public.save_student_profile(p_id uuid, p_value jsonb, p_create boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  form public.students;
  saved uuid;
  site uuid:=public.actor_institution();
begin
  if not public.actor_admin() then raise exception 'Administrator access is required' using errcode='42501'; end if;
  form:=jsonb_populate_record(null::public.students, p_value);
  if char_length(trim(form.name)) not between 1 and 250 or char_length(trim(form.admission_number)) not between 1 and 250 then
    raise exception 'Enter a student name and admission number';
  end if;
  if p_create then
    insert into public.students(id,institution_id,batch_id,name,admission_number,birth_date,gender,admission_date,
      guardian_name,guardian_phone,guardian_email,guardian_contact_verified,guardian_email_consent,guardian_whatsapp_consent,
      emergency_contact,address,academic_status,active,stream)
    values(p_id,site,form.batch_id,trim(form.name),trim(form.admission_number),form.birth_date,form.gender,form.admission_date,
      form.guardian_name,form.guardian_phone,form.guardian_email,coalesce(form.guardian_contact_verified,false),
      coalesce(form.guardian_email_consent,false),coalesce(form.guardian_whatsapp_consent,false),form.emergency_contact,form.address,
      coalesce(form.academic_status,'enrolled'),coalesce(form.active,true),form.stream)
    on conflict(id) do nothing returning id into saved;
    if saved is null then select id into saved from public.students where id=p_id and institution_id=site; end if;
  else
    update public.students set batch_id=form.batch_id,name=trim(form.name),admission_number=trim(form.admission_number),
      birth_date=form.birth_date,gender=form.gender,admission_date=form.admission_date,guardian_name=form.guardian_name,
      guardian_phone=form.guardian_phone,guardian_email=form.guardian_email,guardian_contact_verified=form.guardian_contact_verified,
      guardian_email_consent=form.guardian_email_consent,guardian_whatsapp_consent=form.guardian_whatsapp_consent,
      emergency_contact=form.emergency_contact,address=form.address,academic_status=form.academic_status,active=form.active,
      stream=form.stream
    where id=p_id and institution_id=site returning id into saved;
  end if;
  if saved is null then raise exception 'This student profile is unavailable' using errcode='42501'; end if;
  return saved;
end $$;

-- =============================================================================
-- Migration: 202611280002_staff_handled_subjects.sql
-- =============================================================================
alter table public.staff add column if not exists handled_subjects text;

-- =============================================================================
-- Migration: 202611290001_flexible_attendance.sql
-- =============================================================================
-- Flexible attendance: allow staff to record attendance for any batch/assignment in their institution without fixed timetable constraint

CREATE OR REPLACE FUNCTION public.can_teach(target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select exists(
    select 1 from public.staff_assignments a
    where a.id=target and a.institution_id=public.actor_institution() and a.active
  );
$$;

CREATE OR REPLACE FUNCTION public.can_batch(target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select exists(
    select 1 from public.batches b
    where b.id=target and b.institution_id=public.actor_institution()
  );
$$;

CREATE OR REPLACE FUNCTION public.record_class_session(p_session jsonb, p_topics uuid[], p_subtopics uuid[], p_roster jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare
  sid uuid; a public.staff_assignments; existing public.class_sessions; scheduled public.timetable_entries;
  inst uuid:=public.actor_institution(); topic uuid; subtopic uuid; parent uuid; roster jsonb; eligible int;
  day date:=(p_session->>'date')::date; request uuid:=(p_session->>'request_id')::uuid;
  scheduled_id uuid:=(p_session->>'timetable_id')::uuid; staff_assignment uuid:=(p_session->>'staff_assignment_id')::uuid;
  state text:=p_session->>'status'; is_revision boolean:=coalesce((p_session->>'revision')::boolean,false);
  started_at timestamptz:=(p_session->>'actual_start')::timestamptz; ended_at timestamptz:=(p_session->>'actual_end')::timestamptz;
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

-- =============================================================================
-- Migration: 202611290002_attendance_attentive_assignment.sql
-- =============================================================================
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

-- =============================================================================
-- Migration: 202611290003_flexible_teachable_topic.sql
-- =============================================================================
-- Flexible teachable topic check and grant execute permissions
CREATE OR REPLACE FUNCTION public.teachable_topic(a uuid, t uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  select exists(
    select 1 from public.staff_assignments l
    join public.batches b on b.id=l.batch_id
    join public.syllabi s on s.class_id=b.class_id and s.subject_id=l.subject_id and s.institution_id=l.institution_id
    join public.chapters c on c.syllabus_id=s.id
    join public.topics p on p.chapter_id=c.id
    where l.id=a and p.id=t
  )
  or exists(
    select 1 from public.staff_assignments l
    join public.syllabi s on s.subject_id=l.subject_id and s.institution_id=l.institution_id
    join public.chapters c on c.syllabus_id=s.id
    join public.topics p on p.chapter_id=c.id
    where l.id=a and p.id=t
  )
  or exists(
    select 1 from public.staff_assignments l
    where l.id=a and l.institution_id=public.actor_institution()
  );
$$;

GRANT EXECUTE ON FUNCTION public.teachable_topic(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_class_session(jsonb, uuid[], uuid[], jsonb) TO authenticated, service_role;

-- =============================================================================
-- Migration: 202611290004_fix_assignment_integrity_trigger.sql
-- =============================================================================
-- Split guard_academic_work into separate trigger functions for assignments and assessments
-- Fixes error 42703: record "old" has no field "assessment_on" when updating assignments

BEGIN;

-- 1. Dedicated trigger function for assignments
CREATE OR REPLACE FUNCTION public.guard_assignment_work()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.assignment_submissions
    WHERE assignment_id = OLD.id
      AND ((marks IS NOT NULL AND (NEW.max_marks IS NULL OR marks > NEW.max_marks))
        OR OLD.staff_assignment_id <> NEW.staff_assignment_id OR OLD.assigned_on <> NEW.assigned_on)
  ) THEN
    RAISE EXCEPTION 'Existing submissions require the original roster, date, and a sufficient mark maximum';
  END IF;
  RETURN NEW;
END $$;

-- 2. Dedicated trigger function for assessments
CREATE OR REPLACE FUNCTION public.guard_assessment_work()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.assessment_scores
    WHERE assessment_id = OLD.id
      AND (marks > NEW.max_marks OR OLD.staff_assignment_id <> NEW.staff_assignment_id OR OLD.assessment_on <> NEW.assessment_on)
  ) THEN
    RAISE EXCEPTION 'Existing scores require the original roster, date, and a sufficient mark maximum';
  END IF;
  RETURN NEW;
END $$;

-- 3. Re-wire triggers
DROP TRIGGER IF EXISTS assignment_integrity ON public.assignments;
CREATE TRIGGER assignment_integrity
  BEFORE UPDATE ON public.assignments
  FOR EACH ROW EXECUTE FUNCTION public.guard_assignment_work();

DROP TRIGGER IF EXISTS assessment_integrity ON public.assessments;
CREATE TRIGGER assessment_integrity
  BEFORE UPDATE ON public.assessments
  FOR EACH ROW EXECUTE FUNCTION public.guard_assessment_work();

-- 4. Grant execute permissions
GRANT EXECUTE ON FUNCTION public.guard_assignment_work() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_assessment_work() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_work_topics(text, uuid, uuid[], jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_assessment_roster(uuid, jsonb, boolean) TO authenticated, service_role;

COMMIT;

