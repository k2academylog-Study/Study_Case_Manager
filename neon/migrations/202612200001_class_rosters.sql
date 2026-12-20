begin;

-- Use a separate enrollment scope for students without a named batch. Existing
-- attendance, marks and staff access checks continue to use exact roster IDs.
alter table public.batches add column is_class_roster boolean not null default false;
create unique index class_roster_per_year on public.batches(class_id, academic_year_id)
  where is_class_roster;

create function public.ensure_class_rosters(site uuid, grade uuid, school_year uuid)
returns void language sql security definer set search_path='' as $$
  insert into public.batches(institution_id, class_id, academic_year_id, name, is_class_roster)
  select site, c.id, y.id,
    case when exists (select 1 from public.batches b where b.class_id=c.id
      and b.academic_year_id=y.id and b.name='No batch')
      then 'No batch (class roster)' else 'No batch' end, true
  from public.classes c join public.academic_years y on y.institution_id=c.institution_id
  where c.institution_id=site and (grade is null or c.id=grade)
    and (school_year is null or y.id=school_year)
  on conflict (class_id,academic_year_id) where is_class_roster do nothing;
$$;

create function public.provision_class_rosters() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='classes' then
    perform public.ensure_class_rosters(new.institution_id,new.id,null);
  else
    perform public.ensure_class_rosters(new.institution_id,null,new.id);
    -- Also handle students entered before the first academic year was set up.
    update public.students set batch_id=null
      where institution_id=new.institution_id and batch_id is null;
  end if;
  return new;
end $$;

create trigger class_rosters after insert on public.classes
  for each row execute function public.provision_class_rosters();
create trigger year_rosters after insert on public.academic_years
  for each row execute function public.provision_class_rosters();

-- Empty internal rosters must not block removal of an unused class or year.
-- Foreign keys still prevent deletion when a roster has academic records.
create function public.remove_class_rosters() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from public.batches where is_class_roster and institution_id=old.institution_id
    and ((tg_table_name='classes' and class_id=old.id)
      or (tg_table_name='academic_years' and academic_year_id=old.id));
  return old;
end $$;
create trigger remove_class_rosters before delete on public.classes
  for each row execute function public.remove_class_rosters();
create trigger remove_year_rosters before delete on public.academic_years
  for each row execute function public.remove_class_rosters();

create function public.use_class_roster() returns trigger
language plpgsql security definer set search_path='' as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if new.batch_id is null and new.class_id is not null then
    select b.id into new.batch_id from public.batches b
    join public.academic_years y on y.id=b.academic_year_id
    where b.institution_id=new.institution_id and b.class_id=new.class_id and b.is_class_roster
    order by (today between y.starts_on and y.ends_on) desc,
      (y.starts_on <= today) desc, y.starts_on desc, y.id limit 1;
  end if;
  return new;
end $$;
create trigger student_class_roster before insert or update of batch_id,class_id on public.students
  for each row execute function public.use_class_roster();

select public.ensure_class_rosters(id,null,null) from public.institutions;
-- The existing sync_enrollment trigger opens an enrollment for active students.
update public.students set batch_id=null where batch_id is null and class_id is not null;
revoke all on function public.ensure_class_rosters(uuid,uuid,uuid),
  public.provision_class_rosters(), public.remove_class_rosters(), public.use_class_roster()
  from public,anon,authenticated;
commit;
