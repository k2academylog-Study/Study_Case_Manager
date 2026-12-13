begin;

-- Assigned students derive their class from the batch as before.
alter table public.students
  add column class_id uuid,
  alter column batch_id drop not null,
  add constraint students_unassigned_class_fk foreign key (class_id,institution_id)
    references public.classes(id,institution_id),
  add constraint students_class_or_batch check (batch_id is not null or class_id is not null);

create or replace function public.sync_enrollment() returns trigger language plpgsql security definer set search_path='' as $$
declare d date; original date;
begin
  if tg_op='INSERT' or new.batch_id is distinct from old.batch_id or new.active is distinct from old.active then
    select (now() at time zone coalesce(s.timezone,'Asia/Kolkata'))::date into d
      from public.institutions i left join public.institution_settings s on i.id=s.institution_id where i.id=new.institution_id;
    if tg_op='INSERT' then d:=coalesce(new.admission_date,d); end if;
    select starts_on into original from public.student_enrollments where student_id=new.id and ends_on is null;
    if original is not null then
       if original>=d and new.active and new.batch_id is not null then
          update public.student_enrollments set batch_id=new.batch_id where student_id=new.id and ends_on is null;
          return new;
       end if;
       update public.student_enrollments set ends_on=greatest(starts_on,d-1) where student_id=new.id and ends_on is null;
    end if;
    if new.active and new.batch_id is not null then insert into public.student_enrollments(institution_id,student_id,batch_id,starts_on)
       values(new.institution_id,new.id,new.batch_id,d); end if;
  end if;
  return new;
end $$;
create or replace function public.save_student_profile(p_id uuid, p_value jsonb, p_create boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  form public.students;
  saved uuid;
  site uuid:=public.actor_institution();
begin
  if not public.actor_admin() then raise exception 'Administrator access is required' using errcode='42501'; end if;
  if not p_create then
    select s.* into form from public.students s where s.id=p_id and s.institution_id=site for update;
    if not found then raise exception 'This student profile is unavailable' using errcode='42501'; end if;
  end if;
  form:=jsonb_populate_record(form, p_value);
  if char_length(trim(form.name)) not between 1 and 250 or char_length(trim(form.admission_number)) not between 1 and 250 then
    raise exception 'Enter a student name and admission number';
  end if;
  if form.batch_id is not null then form.class_id := null; end if;
  if p_create then
    insert into public.students(id,institution_id,batch_id,class_id,name,admission_number,birth_date,gender,admission_date,
      guardian_name,guardian_phone,guardian_email,guardian_contact_verified,guardian_email_consent,guardian_whatsapp_consent,
      emergency_contact,address,academic_status,active,stream,school_name)
    values(p_id,site,form.batch_id,form.class_id,trim(form.name),trim(form.admission_number),form.birth_date,form.gender,form.admission_date,
      form.guardian_name,form.guardian_phone,form.guardian_email,coalesce(form.guardian_contact_verified,false),
      coalesce(form.guardian_email_consent,false),coalesce(form.guardian_whatsapp_consent,false),form.emergency_contact,form.address,
      coalesce(form.academic_status,'enrolled'),coalesce(form.active,true),form.stream,nullif(trim(form.school_name),''))
    on conflict(id) do nothing returning id into saved;
    if saved is null then select id into saved from public.students where id=p_id and institution_id=site; end if;
  else
    update public.students set batch_id=form.batch_id,class_id=form.class_id,name=trim(form.name),admission_number=trim(form.admission_number),
      birth_date=form.birth_date,gender=form.gender,admission_date=form.admission_date,guardian_name=form.guardian_name,
      guardian_phone=form.guardian_phone,guardian_email=form.guardian_email,guardian_contact_verified=form.guardian_contact_verified,
      guardian_email_consent=form.guardian_email_consent,guardian_whatsapp_consent=form.guardian_whatsapp_consent,
      emergency_contact=form.emergency_contact,address=form.address,academic_status=form.academic_status,active=form.active,
      stream=form.stream,
      school_name=nullif(trim(form.school_name),'')
    where id=p_id and institution_id=site returning id into saved;
  end if;
  if saved is null then raise exception 'This student profile is unavailable' using errcode='42501'; end if;
  return saved;
end $$;

commit;
