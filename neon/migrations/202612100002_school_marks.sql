begin;

alter table public.students add column school_name text
  check (char_length(trim(school_name)) between 1 and 250);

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
  if p_create then
    insert into public.students(id,institution_id,batch_id,name,admission_number,birth_date,gender,admission_date,
      guardian_name,guardian_phone,guardian_email,guardian_contact_verified,guardian_email_consent,guardian_whatsapp_consent,
      emergency_contact,address,academic_status,active,stream,school_name)
    values(p_id,site,form.batch_id,trim(form.name),trim(form.admission_number),form.birth_date,form.gender,form.admission_date,
      form.guardian_name,form.guardian_phone,form.guardian_email,coalesce(form.guardian_contact_verified,false),
      coalesce(form.guardian_email_consent,false),coalesce(form.guardian_whatsapp_consent,false),form.emergency_contact,form.address,
      coalesce(form.academic_status,'enrolled'),coalesce(form.active,true),form.stream,nullif(trim(form.school_name),''))
    on conflict(id) do nothing returning id into saved;
    if saved is null then select id into saved from public.students where id=p_id and institution_id=site; end if;
  else
    update public.students set batch_id=form.batch_id,name=trim(form.name),admission_number=trim(form.admission_number),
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

create table public.school_exams (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  batch_id uuid not null,
  title text not null check (char_length(trim(title)) between 1 and 160),
  exam_on date not null,
  max_marks numeric(7,2) not null check (max_marks > 0 and max_marks <= 1000),
  foreign key (batch_id, institution_id) references public.batches(id, institution_id),
  unique (id, institution_id)
);

create unique index school_exams_batch_title_date
  on public.school_exams (batch_id, lower(title), exam_on);

create table public.school_marks (
  institution_id uuid not null,
  exam_id uuid not null,
  student_id uuid not null,
  subject text not null,
  marks numeric(7,2) not null check (marks between 0 and 1000),
  primary key (exam_id, student_id, subject),
  foreign key (exam_id, institution_id) references public.school_exams(id, institution_id) on delete cascade,
  foreign key (student_id, institution_id) references public.students(id, institution_id) on delete cascade
);

create index school_marks_student on public.school_marks (student_id);
alter table public.school_exams enable row level security;
alter table public.school_marks enable row level security;
revoke all on public.school_exams, public.school_marks from public, anon, authenticated;

create function public.school_marks_batch_grade(p_batch_id uuid)
returns integer language plpgsql stable set search_path = '' as $$
declare
  class_name text;
  grade int;
begin
  if public.actor_role() is distinct from 'staff' then
    raise exception 'Select a batch assigned to you.' using errcode = '42501';
  end if;

  select lower(c.name) into class_name
  from public.batches b
  join public.classes c on c.id = b.class_id and c.institution_id = b.institution_id
  where b.id = p_batch_id and b.institution_id = public.actor_institution()
    and exists (
      select 1 from public.staff_assignments a
      where a.batch_id = b.id and a.institution_id = b.institution_id
        and a.staff_id = public.actor_staff() and a.active
    );

  if not found then
    raise exception 'Select a batch assigned to you.' using errcode = '42501';
  end if;

  grade := substring(class_name from '(?:^|[^0-9])(1[0-2]|[6-9])(?:[^0-9]|$)')::int;
  grade := coalesce(grade, case substring(class_name from '\m(xii|xi|viii|vii|vi|ix|x)\M')
    when 'vi' then 6 when 'vii' then 7 when 'viii' then 8 when 'ix' then 9
    when 'x' then 10 when 'xi' then 11 when 'xii' then 12 end);
  if grade is null then
    raise exception 'School Marks is available for Classes 6 through 12.';
  end if;
  return grade;
end;
$$;

create function public.school_mark_subjects(p_grade integer, p_stream text)
returns text[] language sql immutable set search_path = '' as $$
  select case
    when p_grade between 6 and 10
      then array['Tamil', 'English', 'Mathematics', 'Science', 'Social Science']
    -- Match the legacy streams supported by parseStudentSubjects in the student form.
    when lower(trim(p_stream)) = 'physics, chemistry, mathematics, biology (pcmb)'
      then array['Physics', 'Chemistry', 'Mathematics', 'Biology']
    when lower(trim(p_stream)) = 'physics, chemistry, mathematics, computer science (pcmc)'
      then array['Physics', 'Chemistry', 'Mathematics', 'Computer Science']
    when lower(trim(p_stream)) = 'physics, chemistry, biology (pcb)'
      then array['Physics', 'Chemistry', 'Biology']
    when lower(trim(p_stream)) = 'physics, chemistry, mathematics (pcm)'
      then array['Physics', 'Chemistry', 'Mathematics']
    when lower(trim(p_stream)) = 'commerce with mathematics'
      then array['Accountancy', 'Business Studies', 'Economics', 'Mathematics']
    when lower(trim(p_stream)) = 'commerce with computer science'
      then array['Accountancy', 'Business Studies', 'Economics', 'Computer Science']
    when lower(trim(p_stream)) = 'arts & humanities'
      then array['History', 'Political Science', 'Geography', 'Economics']
    when lower(trim(p_stream)) = 'common (all subjects)' then array[]::text[]
    else array(
      select distinct on (lower(subject)) subject
      from (
        select regexp_replace(part, '^[[:space:]]+|[[:space:]]+$', '', 'g') as subject, position
        from unnest(string_to_array(p_stream, ',')) with ordinality as parts(part, position)
      ) as trimmed
      where subject <> ''
      order by lower(subject), position
    )
  end;
$$;

create function public.read_school_marks(p_batch_id uuid, p_exam_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  grade integer := public.school_marks_batch_grade(p_batch_id);
  site uuid := public.actor_institution();
begin
  if p_exam_id is not null and not exists (
    select 1 from public.school_exams
    where id = p_exam_id and batch_id = p_batch_id and institution_id = site
  ) then
    raise exception 'This school exam is unavailable.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'students', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'admission_number', s.admission_number,
        'school_name', s.school_name, 'subjects', public.school_mark_subjects(grade, s.stream)
      ) order by s.name, s.admission_number)
      from public.students s
      where s.batch_id = p_batch_id and s.institution_id = site and s.active and s.academic_status = 'enrolled'
    ), '[]'::jsonb),
    'exams', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'title', e.title, 'exam_on', e.exam_on, 'max_marks', e.max_marks
      ) order by e.exam_on desc, e.title, e.id)
      from public.school_exams e where e.batch_id = p_batch_id and e.institution_id = site
    ), '[]'::jsonb),
    'marks', coalesce((
      select jsonb_agg(jsonb_build_object('student_id', m.student_id, 'subject', m.subject, 'marks', m.marks))
      from public.school_marks m
      join public.students s on s.id = m.student_id and s.institution_id = m.institution_id
      where m.exam_id = p_exam_id and m.institution_id = site and s.batch_id = p_batch_id
        and s.active and s.academic_status = 'enrolled'
    ), '[]'::jsonb)
  );
end;
$$;

create function public.save_school_marks(
  p_batch_id uuid, p_title text, p_exam_on date, p_max_marks numeric, p_rows jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  grade integer := public.school_marks_batch_grade(p_batch_id);
  site uuid := public.actor_institution();
  saved_exam uuid;
begin
  if p_title is null or char_length(trim(p_title)) not between 1 and 160
    or p_exam_on is null or not isfinite(p_exam_on)
    or p_max_marks is null or p_max_marks <= 0 or p_max_marks > 1000 or round(p_max_marks, 2) <> p_max_marks then
    raise exception 'Check the school exam name, date, and maximum marks.';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 5000 then
    raise exception 'Enter between 1 and 5,000 marks at a time.';
  end if;

  -- Lock the roster rows being edited so moves and subject changes cannot race the save.
  perform s.id from public.students s
  where s.institution_id = site
    and s.batch_id = p_batch_id
    and s.id in (select r.student_id from jsonb_to_recordset(p_rows) as r(student_id uuid))
  order by s.id for share;

  if exists (
    select 1
    from jsonb_to_recordset(p_rows) as r(student_id uuid, subject text, marks numeric)
    left join public.students s on s.id = r.student_id and s.institution_id = site
      and s.batch_id = p_batch_id and s.active and s.academic_status = 'enrolled'
    where s.id is null
      or not exists (select 1 from unnest(public.school_mark_subjects(grade, s.stream)) as allowed(name)
                     where lower(allowed.name) = lower(trim(r.subject)))
      or r.marks < 0 or r.marks > p_max_marks or round(r.marks, 2) <> r.marks
  ) then
    raise exception 'Each mark must be within the exam maximum and belong to an eligible subject for a student in this batch.';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_rows) as r(student_id uuid, subject text)
    group by r.student_id, lower(trim(r.subject)) having count(*) > 1
  ) then
    raise exception 'Enter one mark per student and subject.';
  end if;

  if not exists (select 1 from jsonb_to_recordset(p_rows) as r(marks numeric) where r.marks is not null)
    and not exists (select 1 from public.school_exams
      where batch_id = p_batch_id and lower(title) = lower(trim(p_title)) and exam_on = p_exam_on)
  then
    raise exception 'Enter at least one mark for a new school exam.';
  end if;

  insert into public.school_exams as e (institution_id, batch_id, title, exam_on, max_marks)
  values (site, p_batch_id, trim(p_title), p_exam_on, p_max_marks)
  on conflict (batch_id, lower(title), exam_on)
  do update set title = e.title where e.max_marks = excluded.max_marks
  returning id into saved_exam;
  if saved_exam is null then
    raise exception 'This exam already exists with a different maximum. Select it from the saved exams.';
  end if;

  delete from public.school_marks m
  using jsonb_to_recordset(p_rows) as r(student_id uuid, subject text, marks numeric)
  where m.exam_id = saved_exam and m.student_id = r.student_id
    and m.subject = lower(trim(r.subject)) and r.marks is null;

  insert into public.school_marks (institution_id, exam_id, student_id, subject, marks)
  select site, saved_exam, r.student_id, lower(trim(r.subject)), r.marks
  from jsonb_to_recordset(p_rows) as r(student_id uuid, subject text, marks numeric)
  where r.marks is not null
  on conflict (exam_id, student_id, subject) do update set marks = excluded.marks;

  return saved_exam;
end;
$$;

revoke all on function public.school_marks_batch_grade(uuid), public.school_mark_subjects(integer, text)
  from public, anon, authenticated;
revoke all on function public.read_school_marks(uuid, uuid), public.save_school_marks(uuid, text, date, numeric, jsonb)
  from public, anon, authenticated;
grant execute on function public.read_school_marks(uuid, uuid), public.save_school_marks(uuid, text, date, numeric, jsonb)
  to authenticated;

commit;
