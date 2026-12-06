begin;

-- Ensure subjects assigned via staff.handled_subjects exist in public.subjects
insert into public.subjects(institution_id, name, description)
select distinct s.institution_id, trim(raw_sub.val), trim(raw_sub.val) || ' subject'
from public.staff s,
     lateral unnest(string_to_array(coalesce(s.handled_subjects, ''), ',')) as raw_sub(val)
where trim(raw_sub.val) <> ''
  and not exists (
    select 1
    from public.subjects existing
    where existing.institution_id = s.institution_id
      and lower(trim(existing.name)) = lower(trim(raw_sub.val))
  );

-- Backfill staff.handled_subjects with any active non-General subjects from staff_assignments
with assigned_missing as (
  select
    s.id as staff_id,
    string_agg(distinct trim(sub.name), ', ' order by trim(sub.name)) as extra_subjects
  from public.staff s
  join public.staff_assignments a on a.staff_id = s.id and a.institution_id = s.institution_id and a.active
  join public.subjects sub on sub.id = a.subject_id and sub.institution_id = s.institution_id
  where trim(coalesce(sub.name, '')) <> ''
    and lower(trim(sub.name)) <> 'general'
    and not exists (
      select 1
      from unnest(string_to_array(coalesce(s.handled_subjects, ''), ',')) as h(val)
      where lower(trim(h.val)) = lower(trim(sub.name))
    )
  group by s.id
)
update public.staff s
set handled_subjects = case
  when nullif(trim(coalesce(s.handled_subjects, '')), '') is null then am.extra_subjects
  else trim(s.handled_subjects) || ', ' || am.extra_subjects
end
from assigned_missing am
where s.id = am.staff_id;

create or replace function public.actor_handles_subject(p_subject_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.staff s,
         lateral unnest(string_to_array(coalesce(s.handled_subjects, ''), ',')) as raw_sub(val)
    where s.id = public.actor_staff()
      and s.institution_id = public.actor_institution()
      and trim(raw_sub.val) <> ''
      and lower(trim(raw_sub.val)) = lower(trim(coalesce(p_subject_name, '')))
  );
$$;

drop policy if exists read_subjects on public.subjects;
create policy read_subjects on public.subjects for select to authenticated using (
  institution_id = (select public.actor_institution())
  and (
    (select public.actor_admin())
    or exists (
      select 1
      from public.staff_assignments a
      where a.subject_id = subjects.id
        and a.active
    )
    or public.actor_handles_subject(subjects.name)
  )
);

drop policy if exists read_syllabi on public.syllabi;
create policy read_syllabi on public.syllabi for select to authenticated using (
  institution_id = (select public.actor_institution())
  and (
    (select public.actor_admin())
    or exists (
      select 1
      from public.staff_assignments a
      join public.batches b on b.id = a.batch_id
      where a.subject_id = syllabi.subject_id
        and b.class_id = syllabi.class_id
        and b.academic_year_id = syllabi.academic_year_id
        and a.active
    )
    or exists (
      select 1
      from public.subjects sub
      where sub.id = syllabi.subject_id
        and public.actor_handles_subject(sub.name)
    )
  )
);

commit;
