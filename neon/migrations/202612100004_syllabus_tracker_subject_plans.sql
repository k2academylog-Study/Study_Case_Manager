begin;

alter table public.syllabus_tracker_plans
  add column batch_id uuid,
  add column subject_id uuid,
  drop constraint syllabus_tracker_plans_items_check,
  add check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) > 0);

update public.syllabus_tracker_plans as plan
set batch_id = assignment.batch_id, subject_id = assignment.subject_id
from public.staff_assignments as assignment
where plan.staff_assignment_id = assignment.id and plan.institution_id = assignment.institution_id;

-- Combine teacher-specific plans for the same batch, subject and period.
-- A whole-topic target already includes its subtopics.
with grouped as (
  select array_agg(id order by created_at, id) as ids
  from public.syllabus_tracker_plans
  group by institution_id, batch_id, subject_id, period, period_start
  having count(*) > 1
), selections as (
  select distinct grouped.ids[1] as keep_id, item.kind, item.id
  from grouped
  join public.syllabus_tracker_plans plan on plan.id = any(grouped.ids)
  cross join lateral jsonb_to_recordset(plan.items) as item(kind text, id uuid)
), merged as (
  select item.keep_id, jsonb_agg(jsonb_build_object('kind', item.kind, 'id', item.id)
    order by item.kind, item.id) as items
  from selections item
  where item.kind <> 'subtopic' or not exists (
    select 1 from public.subtopics st
    join selections parent on parent.keep_id = item.keep_id and parent.kind = 'topic' and parent.id = st.topic_id
    where st.id = item.id
  )
  group by item.keep_id
), updated as (
  update public.syllabus_tracker_plans plan set items = merged.items
  from merged where plan.id = merged.keep_id
  returning plan.id
)
delete from public.syllabus_tracker_plans plan
using grouped, updated
where updated.id = grouped.ids[1] and plan.id = any(grouped.ids[2:]);

drop function public.save_syllabus_tracker_plan(uuid, text, date, jsonb);

alter table public.syllabus_tracker_plans
  drop column staff_assignment_id,
  alter column batch_id set not null,
  alter column subject_id set not null,
  add foreign key (batch_id, institution_id) references public.batches(id, institution_id) on delete cascade,
  add foreign key (subject_id, institution_id) references public.subjects(id, institution_id) on delete cascade,
  add unique (batch_id, subject_id, period, period_start);

create function public.save_subject_syllabus_plan(
  p_batch_id uuid, p_subject_id uuid, p_period text, p_period_start date, p_items jsonb
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  site uuid := public.actor_institution();
  curriculum_id uuid;
begin
  if public.actor_admin() is not true then
    raise exception 'Administrator access is required.' using errcode = '42501';
  end if;

  if p_period_start is null or not isfinite(p_period_start)
    or not coalesce((p_period = 'week' and extract(isodow from p_period_start) = 1)
      or (p_period = 'month' and extract(day from p_period_start) = 1), false)
  then
    raise exception 'Choose a valid week or month.';
  end if;

  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Select topics or subtopics for the target.';
  end if;

  select s.id into curriculum_id
  from public.batches b
  join public.subjects subject on subject.id = p_subject_id and subject.institution_id = b.institution_id
  left join public.syllabi s on s.institution_id = b.institution_id and s.class_id = b.class_id
    and s.subject_id = subject.id and s.academic_year_id = b.academic_year_id
  where b.id = p_batch_id and b.institution_id = site
  for share of b, subject;
  if not found then
    raise exception 'This subject or batch is unavailable.' using errcode = '42501';
  end if;

  if jsonb_array_length(p_items) = 0 then
    delete from public.syllabus_tracker_plans
    where institution_id = site and batch_id = p_batch_id and subject_id = p_subject_id
      and period = p_period and period_start = p_period_start;
    return true;
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_items) as item(kind text, id uuid)
    left join public.subtopics st on item.kind = 'subtopic' and st.id = item.id and st.institution_id = site
    left join public.topics t on t.id = case when item.kind = 'topic' then item.id else st.topic_id end
      and t.institution_id = site
    left join public.chapters c on c.id = t.chapter_id and c.institution_id = site
    where c.syllabus_id is null or curriculum_id is null or c.syllabus_id <> curriculum_id
  ) then
    raise exception 'Select targets from the curriculum for this class, subject, and academic year.';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_items) as item(kind text, id uuid)
    group by item.kind, item.id having count(*) > 1
  ) or exists (
    select 1
    from jsonb_to_recordset(p_items) as child(kind text, id uuid)
    join public.subtopics st on child.kind = 'subtopic' and st.id = child.id
    join jsonb_to_recordset(p_items) as parent(kind text, id uuid)
      on parent.kind = 'topic' and parent.id = st.topic_id
  ) then
    raise exception 'Select a whole topic or its individual subtopics once per target.';
  end if;

  insert into public.syllabus_tracker_plans (institution_id, batch_id, subject_id, period, period_start, items)
  values (site, p_batch_id, p_subject_id, p_period, p_period_start, p_items)
  on conflict (batch_id, subject_id, period, period_start) do update set items = excluded.items;
  return true;
end;
$$;

revoke all on function public.save_subject_syllabus_plan(uuid, uuid, text, date, jsonb) from public, anon;
grant execute on function public.save_subject_syllabus_plan(uuid, uuid, text, date, jsonb) to authenticated;

commit;
