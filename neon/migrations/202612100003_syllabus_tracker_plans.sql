begin;

create table public.syllabus_tracker_plans (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  staff_assignment_id uuid not null,
  period text not null check (period in ('week', 'month')),
  period_start date not null check (
    isfinite(period_start)
    and ((period = 'week' and extract(isodow from period_start) = 1)
      or (period = 'month' and extract(day from period_start) = 1))
  ),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 500),
  created_at timestamptz not null default now(),
  foreign key (staff_assignment_id, institution_id)
    references public.staff_assignments(id, institution_id) on delete cascade,
  unique (staff_assignment_id, period, period_start)
);

create index syllabus_tracker_plans_institution
  on public.syllabus_tracker_plans (institution_id, created_at desc);
alter table public.syllabus_tracker_plans enable row level security;
revoke all on public.syllabus_tracker_plans from public, anon, authenticated;
grant select on public.syllabus_tracker_plans to authenticated;
create policy read_syllabus_tracker_plans on public.syllabus_tracker_plans for select to authenticated
  using (institution_id = (select public.actor_institution()) and (select public.actor_admin()));

create function public.save_syllabus_tracker_plan(
  p_assignment_id uuid, p_period text, p_period_start date, p_items jsonb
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
  if jsonb_array_length(p_items) > 500 then
    raise exception 'Select up to 500 topics or subtopics.';
  end if;

  select s.id into curriculum_id
  from public.staff_assignments a
  join public.batches b on b.id = a.batch_id and b.institution_id = a.institution_id
  left join public.syllabi s on s.institution_id = a.institution_id and s.class_id = b.class_id
    and s.subject_id = a.subject_id and s.academic_year_id = b.academic_year_id
  where a.id = p_assignment_id and a.institution_id = site and a.active
  for share of a, b;
  if not found then
    raise exception 'This teaching assignment is unavailable.' using errcode = '42501';
  end if;

  if jsonb_array_length(p_items) = 0 then
    delete from public.syllabus_tracker_plans
    where institution_id = site and staff_assignment_id = p_assignment_id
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

  insert into public.syllabus_tracker_plans (institution_id, staff_assignment_id, period, period_start, items)
  values (site, p_assignment_id, p_period, p_period_start, p_items)
  on conflict (staff_assignment_id, period, period_start) do update set items = excluded.items;
  return true;
end;
$$;

revoke all on function public.save_syllabus_tracker_plan(uuid, text, date, jsonb) from public, anon;
grant execute on function public.save_syllabus_tracker_plan(uuid, text, date, jsonb) to authenticated;

commit;
