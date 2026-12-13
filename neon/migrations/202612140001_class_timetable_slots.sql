begin;

create or replace function public.validate_schedule() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  a public.staff_assignments;
  b_class_id uuid;
  grade text;
  junior boolean;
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
    elsif new.class_id is distinct from b_class_id then
      raise exception 'Choose a teaching assignment for this class';
    end if;
  end if;

  select * into rules from public.institution_settings where institution_id = new.institution_id;
  local_start := new.starts_at at time zone coalesce(rules.timezone, 'Asia/Kolkata');
  local_end := new.ends_at at time zone coalesce(rules.timezone, 'Asia/Kolkata');
  select coalesce(substring(c.name from '(?:^|\D)(1[0-2]|[6-9])(?:\D|$)'),
                  substring(upper(c.name) from '\m(VI|VII|VIII|IX|X|XI|XII)\M'))
    into grade from public.classes c
    where c.id = new.class_id and c.institution_id = new.institution_id;
  junior := grade in ('6','7','8','VI','VII','VIII');
  if local_start::date <> local_end::date
    or extract(isodow from local_start) = 7
    or not (
      (junior is not false and (local_start::time, local_end::time) in
        ((time '06:00',time '07:00'),(time '18:00',time '19:00'),(time '19:00',time '20:00')))
      or (junior is not true and (local_start::time, local_end::time) in
        ((time '05:00',time '06:00'),(time '19:00',time '21:00')))
    ) then
    raise exception 'Choose a Monday to Saturday timetable slot for this class';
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

commit;
