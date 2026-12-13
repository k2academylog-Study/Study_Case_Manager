begin;

alter table public.timetable_entries
  add column batch_id uuid,
  add column subject_id uuid,
  add foreign key (batch_id,institution_id) references public.batches(id,institution_id),
  add foreign key (subject_id,institution_id) references public.subjects(id,institution_id);

create index timetable_class_time on public.timetable_entries(institution_id,class_id,starts_at);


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
        and (new.batch_id is null or coalesce(e.batch_id,t.batch_id) = new.batch_id
          or (e.staff_assignment_id is null and e.batch_id is null and exists (
            select 1 from public.batches b where b.id=new.batch_id and b.class_id=e.class_id)))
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

  if new.subject_id is not null then
    if new.batch_id is not null and not exists (
      select 1 from public.batches b where b.id=new.batch_id and b.class_id=new.class_id
        and b.institution_id=new.institution_id
    ) then raise exception 'Select a batch belonging to this class'; end if;
    if new.staff_assignment_id is not null and
      (new.batch_id is distinct from a.batch_id or new.subject_id is distinct from a.subject_id) then
      raise exception 'The teaching assignment must match the scheduled batch and subject';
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

  if exists(
    select 1 from public.timetable_entries e
    left join public.staff_assignments t on t.id = e.staff_assignment_id
    where e.institution_id = new.institution_id and e.id <> new.id and e.status <> 'cancelled'
      and e.starts_at < new.ends_at and e.ends_at > new.starts_at
      and (t.staff_id = a.staff_id or (e.class_id = new.class_id and (
        coalesce(e.batch_id,t.batch_id) is null or coalesce(new.batch_id,a.batch_id) is null
        or coalesce(e.batch_id,t.batch_id) = coalesce(new.batch_id,a.batch_id))))
  ) then
    raise exception 'A class or teacher is already booked on %. No changes were saved.', local_start::date;
  end if;

  if exists(
    select 1 from public.calendar_events e
    left join public.batches cb on cb.id = e.batch_id
    where e.institution_id = new.institution_id
      and e.event_type = 'holiday'
      and (
        e.batch_id is null
        or e.batch_id = coalesce(new.batch_id,a.batch_id)
        or (new.staff_assignment_id is null and new.batch_id is null and new.class_id is not null and cb.class_id = new.class_id)
      )
      and e.starts_at < new.ends_at
      and e.ends_at > new.starts_at
  ) then
    raise exception 'A holiday overlaps this session';
  end if;

  return new;
end $$;


create function public.schedule_weekly_slot(
  p_class text, p_batch uuid, p_subject uuid, p_day date, p_start time, p_end time
) returns integer language plpgsql security invoker set search_path='' as $$
declare
  site uuid := public.actor_institution();
  cls uuid;
  zone text;
  subject_name text;
  last_day date;
  assignment_id uuid;
  series uuid := gen_random_uuid();
  saved integer;
begin
  if public.actor_admin() is not true then
    raise exception 'Administrator access is required.' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(site::text, 0));
  if p_class ~ '^class:Class (6|7|8|9|10|11|12)$' then
    select id into cls from public.classes where institution_id=site and name=substr(p_class,7);
    if cls is null then
      insert into public.classes(institution_id,name,description)
      values(site,substr(p_class,7),'Academic year group') returning id into cls;
    end if;
  else
    select id into cls from public.classes where institution_id=site and id=p_class::uuid;
  end if;
  select name into subject_name from public.subjects where institution_id=site and id=p_subject;
  if cls is null or subject_name is null or not isfinite(p_day) then
    raise exception 'Choose a valid class, subject and date.';
  end if;
  select timezone into zone from public.institution_settings where institution_id=site;
  zone := coalesce(zone,'Asia/Kolkata');
  select y.ends_on into last_day from public.academic_years y
    where y.institution_id=site and p_day between y.starts_on and y.ends_on
      and (p_batch is null or exists (
        select 1 from public.batches b where b.id=p_batch and b.institution_id=site
          and b.class_id=cls and b.academic_year_id=y.id))
    order by y.starts_on desc limit 1;
  if p_batch is not null and last_day is null then
    raise exception 'Choose a batch for this class and academic year.';
  end if;
  last_day := coalesce(last_day,p_day+357);
  if not isfinite(last_day) or last_day-p_day > 366 then
    raise exception 'Check the academic year dates.';
  end if;
  select (array_agg(id))[1] into assignment_id from public.staff_assignments
    where institution_id=site and batch_id=p_batch and subject_id=p_subject and active
    having count(*)=1;

  with slots as (
    select ((p_day+n)+p_start) at time zone zone as starts,
           ((p_day+n)+p_end) at time zone zone as ends
    from generate_series(0,last_day-p_day,7) n
  )
  insert into public.timetable_entries(institution_id,class_id,batch_id,subject_id,
    staff_assignment_id,title,starts_at,ends_at,recurrence_id)
  select site,cls,p_batch,p_subject,assignment_id,subject_name,starts,ends,series
  from slots where not exists (
    select 1 from public.calendar_events h left join public.batches b on b.id=h.batch_id
    where h.institution_id=site and h.event_type='holiday' and h.starts_at<ends and h.ends_at>starts
      and (h.batch_id is null or h.batch_id=p_batch or (p_batch is null and b.class_id=cls))
  );
  get diagnostics saved = row_count;
  if saved=0 then raise exception 'All dates in this series are holidays.'; end if;
  return saved;
end $$;

revoke all on function public.schedule_weekly_slot(text,uuid,uuid,date,time,time) from public,anon;
grant execute on function public.schedule_weekly_slot(text,uuid,uuid,date,time,time) to authenticated;
commit;
