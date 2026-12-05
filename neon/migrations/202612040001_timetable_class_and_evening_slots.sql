begin;

alter table public.timetable_entries
  alter column staff_assignment_id drop not null,
  add column if not exists class_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'timetable_entries_class_fk'
  ) then
    alter table public.timetable_entries
      add constraint timetable_entries_class_fk
      foreign key (class_id, institution_id) references public.classes(id, institution_id);
  end if;
end $$;

insert into public.classes (institution_id, name, description)
select i.id, 'Class ' || g, 'Academic year group'
from public.institutions i
cross join generate_series(6, 12) as g
where not exists (
  select 1 from public.classes c
  where c.institution_id = i.id
    and c.name ~* ('(^|\D)' || g::text || '(\D|$)')
);

update public.timetable_entries e
set class_id = b.class_id
from public.staff_assignments a
join public.batches b on b.id = a.batch_id
where e.staff_assignment_id = a.id
  and e.class_id is null;

drop policy if exists read_timetable_entries on public.timetable_entries;
create policy read_timetable_entries on public.timetable_entries for select to authenticated using (
  institution_id = (select public.actor_institution())
  and (
    (select public.actor_admin())
    or staff_assignment_id is null
    or public.can_teach(staff_assignment_id)
  )
);

create or replace function public.validate_schedule() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  a public.staff_assignments;
  b_class_id uuid;
  rules public.institution_settings;
  local_start timestamp;
  local_end timestamp;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.institution_id::text, 0));
  if tg_table_name = 'calendar_events' then
    if new.event_type = 'holiday' and exists(
      select 1 from public.timetable_entries e
      left join public.staff_assignments t on t.id = e.staff_assignment_id
      where e.institution_id = new.institution_id
        and e.status <> 'cancelled'
        and (new.batch_id is null or t.batch_id = new.batch_id)
        and e.starts_at < new.ends_at
        and e.ends_at > new.starts_at
    ) then
      raise exception 'Cancel or reschedule overlapping classes before creating this holiday';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and (old.class_id, old.staff_assignment_id, old.starts_at, old.ends_at, old.status) is distinct from (new.class_id, new.staff_assignment_id, new.starts_at, new.ends_at, new.status) then
    if exists(select 1 from public.class_sessions c where c.timetable_id = old.id) then
      raise exception 'A timetable entry with a saved session cannot be changed';
    end if;
    insert into public.timetable_history(institution_id, timetable_id, previous_start, previous_end, status, actor_id)
      values(old.institution_id, old.id, old.starts_at, old.ends_at, old.status, auth.uid());
    if new.status <> 'cancelled' and (old.starts_at, old.ends_at) is distinct from (new.starts_at, new.ends_at) then
      new.status := 'rescheduled';
    end if;
  end if;

  if new.status = 'cancelled' then
    return new;
  end if;

  if new.staff_assignment_id is not null then
    select * into a from public.staff_assignments where id = new.staff_assignment_id;
    if not coalesce(a.active, false) then
      raise exception 'Select an active teaching assignment';
    end if;
    select b.class_id into b_class_id from public.batches b where b.id = a.batch_id;
    if new.class_id is null then
      new.class_id := b_class_id;
    end if;
  end if;

  select * into rules from public.institution_settings where institution_id = new.institution_id;
  local_start := new.starts_at at time zone coalesce(rules.timezone, 'Asia/Kolkata');
  local_end := new.ends_at at time zone coalesce(rules.timezone, 'Asia/Kolkata');
  if local_start::date <> local_end::date
    or local_end <= local_start
    or extract(isodow from local_start)::smallint = 7
    or not (
      (local_start::time >= time '06:00' and local_end::time <= time '08:00')
      or (local_start::time >= time '18:00' and local_end::time <= time '20:00')
      or (local_start::time >= time '19:00' and local_end::time <= time '21:00')
    ) then
    raise exception 'Timetable classes must be Monday to Saturday within Morning (6:00 AM - 8:00 AM), Evening (6:00 PM - 8:00 PM), or Evening (7:00 PM - 9:00 PM)';
  end if;

  if new.staff_assignment_id is not null and exists(
    select 1 from public.timetable_entries e
    join public.staff_assignments t on t.id = e.staff_assignment_id
    where e.institution_id = new.institution_id
      and e.id <> new.id
      and e.status <> 'cancelled'
      and (t.batch_id = a.batch_id or t.staff_id = a.staff_id)
      and e.starts_at < new.ends_at
      and e.ends_at > new.starts_at
  ) then
    raise exception 'The staff member or batch already has a class during this period';
  end if;

  if exists(
    select 1 from public.calendar_events e
    left join public.batches cb on cb.id = e.batch_id
    where e.institution_id = new.institution_id
      and e.event_type = 'holiday'
      and (
        e.batch_id is null
        or (new.staff_assignment_id is not null and e.batch_id = a.batch_id)
        or (new.staff_assignment_id is null and new.class_id is not null and cb.class_id = new.class_id)
      )
      and e.starts_at < new.ends_at
      and e.ends_at > new.starts_at
  ) then
    raise exception 'A holiday overlaps this session';
  end if;

  return new;
end $$;

create or replace function public.schedule_recurrence(p_value jsonb, p_weeks int) returns setof public.timetable_entries
language plpgsql security invoker set search_path='' as $$
declare
  n int;
  series uuid := gen_random_uuid();
  zone text;
  starts timestamptz;
  ends timestamptz;
  asgn_id uuid := nullif(p_value->>'staff_assignment_id', '')::uuid;
  cls_id uuid := nullif(p_value->>'class_id', '')::uuid;
begin
  if not public.actor_admin() or p_weeks not between 2 and 52 then
    raise exception 'Invalid recurring schedule';
  end if;
  select timezone into zone from public.institution_settings limit 1;
  zone := coalesce(zone, 'Asia/Kolkata');
  starts := (p_value->>'starts_at')::timestamptz;
  ends := (p_value->>'ends_at')::timestamptz;
  for n in 0..p_weeks-1 loop
    return query insert into public.timetable_entries(institution_id, class_id, staff_assignment_id, title, starts_at, ends_at, recurrence_id)
      values(
        public.actor_institution(),
        cls_id,
        asgn_id,
        p_value->>'title',
        ((starts at time zone zone) + n * interval '7 days') at time zone zone,
        ((ends at time zone zone) + n * interval '7 days') at time zone zone,
        series
      ) returning *;
  end loop;
end $$;

notify pgrst, 'reload schema';

commit;
