begin;

alter table public.student_observations
  alter column session_id drop not null;

alter table public.student_observations
  add column if not exists observed_on date default current_date,
  add column if not exists staff_id uuid references public.staff(id) on delete set null,
  add column if not exists subject_id uuid references public.subjects(id) on delete set null;

update public.student_observations o
set observed_on = s.date
from public.class_sessions s
where o.session_id = s.id
  and o.observed_on is null;

update public.student_observations
set observed_on = coalesce(observed_on, created_at::date, current_date)
where observed_on is null;

alter table public.student_observations
  alter column observed_on set default current_date,
  alter column observed_on set not null;

create or replace function public.sync_student_observation_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_session_date date;
begin
  if new.session_id is not null and new.observed_on is null then
    select date into v_session_date from public.class_sessions where id = new.session_id;
    new.observed_on := coalesce(v_session_date, current_date);
  end if;
  if new.observed_on is null then
    new.observed_on := current_date;
  end if;
  return new;
end $$;

drop trigger if exists fill_student_observation_defaults on public.student_observations;
create trigger fill_student_observation_defaults
  before insert or update on public.student_observations
  for each row execute function public.sync_student_observation_defaults();

drop policy if exists read_student_observations on public.student_observations;
create policy read_student_observations on public.student_observations for select to authenticated using (
  institution_id = (select public.actor_institution())
  and (
    (select public.actor_admin())
    or (session_id is not null and exists (
      select 1 from public.class_sessions s where s.id = student_observations.session_id
    ))
    or (session_id is null and (
      staff_id = (select public.actor_staff())
      or exists (
        select 1 from public.students st
        where st.id = student_observations.student_id
          and public.can_batch(st.batch_id)
      )
    ))
  )
);

grant insert, update, delete on public.student_observations to authenticated;

drop policy if exists insert_student_observations on public.student_observations;
create policy insert_student_observations on public.student_observations for insert to authenticated with check (
  institution_id = (select public.actor_institution())
  and ((select public.actor_admin()) or (select public.actor_staff()) is not null)
  and exists (
    select 1 from public.students st
    where st.id = student_observations.student_id
      and st.institution_id = student_observations.institution_id
  )
);

drop policy if exists update_student_observations on public.student_observations;
create policy update_student_observations on public.student_observations for update to authenticated using (
  institution_id = (select public.actor_institution())
  and ((select public.actor_admin()) or staff_id = (select public.actor_staff()) or staff_id is null)
) with check (
  institution_id = (select public.actor_institution())
  and ((select public.actor_admin()) or (select public.actor_staff()) is not null)
);

drop policy if exists delete_student_observations on public.student_observations;
create policy delete_student_observations on public.student_observations for delete to authenticated using (
  institution_id = (select public.actor_institution())
  and ((select public.actor_admin()) or staff_id = (select public.actor_staff()))
);

commit;
