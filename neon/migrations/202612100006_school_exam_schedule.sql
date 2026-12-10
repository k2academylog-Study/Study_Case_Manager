begin;

create function public.exam_school_key(name text)
returns text language sql immutable strict set search_path = '' as $$
  select lower(btrim(regexp_replace(name, '[[:space:]]+', ' ', 'g')))
$$;

create table public.school_exam_schedule (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  school_name text not null check (char_length(public.exam_school_key(school_name)) between 1 and 250),
  class_id uuid not null,
  subject_name text not null check (char_length(trim(subject_name)) between 1 and 250),
  exam_on date not null check (isfinite(exam_on)),
  exam_time time,
  created_at timestamptz not null default now(),
  foreign key (class_id, institution_id) references public.classes(id, institution_id) on delete cascade
);

create index school_exam_schedule_date on public.school_exam_schedule (institution_id, exam_on);
create unique index school_exam_schedule_exam on public.school_exam_schedule
  (institution_id, class_id, public.exam_school_key(school_name), lower(trim(subject_name)), exam_on, exam_time)
  nulls not distinct;
create index students_exam_school_lookup on public.students
  (institution_id, batch_id, public.exam_school_key(school_name))
  where active and academic_status = 'enrolled' and school_name is not null;

create function public.staff_can_view_school_exam(p_class_id uuid, p_school_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.actor_role() = 'staff' and exists (
    select 1
    from public.staff_assignments assignment
    join public.batches batch on batch.id = assignment.batch_id and batch.institution_id = assignment.institution_id
    join public.students student on student.batch_id = batch.id and student.institution_id = batch.institution_id
    where assignment.institution_id = public.actor_institution()
      and assignment.staff_id = public.actor_staff() and assignment.active
      and batch.class_id = p_class_id and student.active and student.academic_status = 'enrolled'
      and student.school_name is not null
      and public.exam_school_key(student.school_name) = public.exam_school_key(p_school_name)
  )
$$;

create function public.list_exam_schedule_schools()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(schools.name order by schools.name), '[]'::jsonb)
  from (
    select min(btrim(regexp_replace(student.school_name, '[[:space:]]+', ' ', 'g'))) as name
    from public.students student
    where public.actor_admin() and student.institution_id = public.actor_institution()
      and student.active and student.academic_status = 'enrolled'
      and public.exam_school_key(student.school_name) <> ''
    group by public.exam_school_key(student.school_name)
  ) schools
$$;

revoke all on function public.staff_can_view_school_exam(uuid, text), public.list_exam_schedule_schools()
  from public, anon, authenticated;
grant execute on function public.staff_can_view_school_exam(uuid, text), public.list_exam_schedule_schools()
  to authenticated;

alter table public.school_exam_schedule enable row level security;
revoke all on public.school_exam_schedule from public, anon, authenticated;
grant select, insert, update, delete on public.school_exam_schedule to authenticated;
grant select, insert, update, delete on public.school_exam_schedule to service_role;

create policy admin_manage_school_exam_schedule on public.school_exam_schedule for all to authenticated
  using (institution_id = (select public.actor_institution()) and (select public.actor_admin()))
  with check (institution_id = (select public.actor_institution()) and (select public.actor_admin()));
create policy staff_read_school_exam_schedule on public.school_exam_schedule for select to authenticated
  using (institution_id = (select public.actor_institution()) and public.staff_can_view_school_exam(class_id, school_name));

commit;
