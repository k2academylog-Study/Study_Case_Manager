-- Combined Neon PostgreSQL Schema for Study Case Manager (run via `npm run db:migrate` or parts 1-5 in Neon SQL Editor).

-- Neon PostgreSQL compatibility schema for Study Case Manager.
-- Run this before applying the migrations in neon/migrations/ (automated via `npm run db:migrate`).

do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then
      execute format('create role %I nologin', r);
    end if;
  end loop;
  execute format('grant anon, authenticated, service_role to %I', current_user);
end $$;

grant usage on schema public to anon, authenticated, service_role;

create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  password_hash text,
  user_metadata jsonb not null default '{}'::jsonb,
  email_confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists auth_users_email_lower on auth.users (lower(email));

create table if not exists auth.reset_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  token_type text not null check (token_type in ('recovery', 'invite')),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists auth_reset_tokens_user on auth.reset_tokens (user_id, created_at desc);

create or replace function auth.jwt() returns jsonb
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
$$;

create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(coalesce(auth.jwt()->>'sub', ''), '')::uuid;
$$;

grant select on auth.users to service_role;
grant all on auth.users, auth.reset_tokens to service_role;
grant execute on function auth.jwt() to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create schema if not exists storage;
grant usage on schema storage to anon, authenticated, service_role;

create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz not null default now()
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null references storage.buckets(id) on delete cascade,
  name text not null,
  content bytea,
  content_type text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(bucket_id, name)
);
alter table storage.objects enable row level security;

create or replace function storage.foldername(name text) returns text[]
language sql immutable as $$
  select case
    when array_length(string_to_array(name, '/'), 1) > 1
    then (string_to_array(name, '/'))[1 : array_length(string_to_array(name, '/'), 1) - 1]
    else array[]::text[]
  end;
$$;

grant select on storage.buckets to authenticated, service_role;
grant select, insert, update, delete on storage.objects to authenticated, service_role;
grant execute on function storage.foldername(text) to anon, authenticated, service_role;

create table if not exists public.schema_migrations (
  version text primary key,
  applied_at timestamptz not null default now()
);

-- =============================================================================
-- Migration: 202611270001_schema.sql
-- =============================================================================
begin;
create table public.institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  demo boolean not null default false,
  logo_path text,
  created_at timestamptz not null default now()
);
alter table public.institutions enable row level security;
revoke all on public.institutions from public,anon,authenticated;

create function public.touch_updated_at() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function public.touch_updated_at() from public;

create table public.staff (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  name text not null,
  email text,
  phone text,
  whatsapp text,
  qualifications text,
  experience_years numeric check(experience_years>=0),
  joining_date date,
  employment_status text not null default 'employed' check(employment_status in ('employed','on_leave','departed')),
  email_consent boolean not null default false,
  whatsapp_consent boolean not null default false,
  active boolean not null default true,
  photo_path text,
  unique(institution_id,email),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.staff enable row level security;
revoke all on public.staff from public,anon,authenticated;
create index staff_institution on public.staff(institution_id,created_at desc);
create trigger touch_staff before update on public.staff for each row execute function public.touch_updated_at();

create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  staff_id uuid,
  foreign key (staff_id,institution_id) references public.staff(id,institution_id),
  user_id uuid not null unique references auth.users(id),
  display_name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.profiles enable row level security;
revoke all on public.profiles from public,anon,authenticated;
create index profiles_institution on public.profiles(institution_id,created_at desc);
create trigger touch_profiles before update on public.profiles for each row execute function public.touch_updated_at();

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  profile_id uuid not null,
  foreign key (profile_id,institution_id) references public.profiles(id,institution_id),
  role text not null check(role in ('admin','staff')),
  unique(profile_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.user_roles enable row level security;
revoke all on public.user_roles from public,anon,authenticated;
create index user_roles_institution on public.user_roles(institution_id,created_at desc);
create trigger touch_user_roles before update on public.user_roles for each row execute function public.touch_updated_at();

create table public.role_permissions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  role text not null check(role in ('admin','staff')),
  permission text not null,
  enabled boolean not null default true,
  unique(institution_id,role,permission),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.role_permissions enable row level security;
revoke all on public.role_permissions from public,anon,authenticated;
create index role_permissions_institution on public.role_permissions(institution_id,created_at desc);
create trigger touch_role_permissions before update on public.role_permissions for each row execute function public.touch_updated_at();

create table public.academic_years (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  name text not null,
  starts_on date not null,
  ends_on date not null check(ends_on>=starts_on),
  unique(institution_id,name),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.academic_years enable row level security;
revoke all on public.academic_years from public,anon,authenticated;
create index academic_years_institution on public.academic_years(institution_id,created_at desc);
create trigger touch_academic_years before update on public.academic_years for each row execute function public.touch_updated_at();

create table public.academic_terms (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  academic_year_id uuid not null,
  foreign key (academic_year_id,institution_id) references public.academic_years(id,institution_id),
  name text not null,
  starts_on date not null,
  ends_on date not null check(ends_on>=starts_on),
  unique(academic_year_id,name),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.academic_terms enable row level security;
revoke all on public.academic_terms from public,anon,authenticated;
create index academic_terms_institution on public.academic_terms(institution_id,created_at desc);
create trigger touch_academic_terms before update on public.academic_terms for each row execute function public.touch_updated_at();

create table public.institution_settings (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  institution_name text not null,
  contact_email text,
  timezone text not null default 'Asia/Kolkata',
  class_minutes int not null default 45 check(class_minutes between 1 and 1440),
  attendance_threshold numeric not null default 75 check(attendance_threshold between 0 and 100),
  assessment_threshold numeric not null default 50 check(assessment_threshold between 0 and 100),
  decline_threshold numeric not null default 15 check(decline_threshold between 0 and 100),
  pending_threshold int not null default 3 check(pending_threshold>0),
  consecutive_absences int not null default 3 check(consecutive_absences>0),
  ai_daily_limit int not null default 20 check(ai_daily_limit between 1 and 500),
  retention_days int not null default 365 check(retention_days>=30),
  syllabus_weighting text not null default 'weight' check(syllabus_weighting in ('weight','minutes')),
  late_present boolean not null default true,
  exclude_excused boolean not null default true,
  ai_enabled boolean not null default false,
  working_days smallint[] default '{1,2,3,4,5,6}',
  opens_at time,
  closes_at time,
  unique(institution_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.institution_settings enable row level security;
revoke all on public.institution_settings from public,anon,authenticated;
create index institution_settings_institution on public.institution_settings(institution_id,created_at desc);
create trigger touch_institution_settings before update on public.institution_settings for each row execute function public.touch_updated_at();

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  name text not null,
  description text,
  unique(institution_id,name),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.classes enable row level security;
revoke all on public.classes from public,anon,authenticated;
create index classes_institution on public.classes(institution_id,created_at desc);
create trigger touch_classes before update on public.classes for each row execute function public.touch_updated_at();

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  name text not null,
  description text,
  unique(institution_id,name),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.subjects enable row level security;
revoke all on public.subjects from public,anon,authenticated;
create index subjects_institution on public.subjects(institution_id,created_at desc);
create trigger touch_subjects before update on public.subjects for each row execute function public.touch_updated_at();

create table public.batches (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  class_id uuid not null,
  foreign key (class_id,institution_id) references public.classes(id,institution_id),
  academic_year_id uuid not null,
  foreign key (academic_year_id,institution_id) references public.academic_years(id,institution_id),
  name text not null,
  unique(class_id,academic_year_id,name),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.batches enable row level security;
revoke all on public.batches from public,anon,authenticated;
create index batches_institution on public.batches(institution_id,created_at desc);
create trigger touch_batches before update on public.batches for each row execute function public.touch_updated_at();

create table public.class_subjects (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  class_id uuid not null,
  foreign key (class_id,institution_id) references public.classes(id,institution_id),
  subject_id uuid not null,
  foreign key (subject_id,institution_id) references public.subjects(id,institution_id),
  unique(class_id,subject_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.class_subjects enable row level security;
revoke all on public.class_subjects from public,anon,authenticated;
create index class_subjects_institution on public.class_subjects(institution_id,created_at desc);
create trigger touch_class_subjects before update on public.class_subjects for each row execute function public.touch_updated_at();

create table public.students (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  batch_id uuid not null,
  foreign key (batch_id,institution_id) references public.batches(id,institution_id),
  name text not null,
  admission_number text not null,
  birth_date date,
  gender text,
  admission_date date,
  guardian_name text,
  guardian_phone text,
  guardian_email text,
  guardian_email_consent boolean not null default false,
  guardian_whatsapp_consent boolean not null default false,
  emergency_contact text,
  address text,
  photo_path text,
  academic_status text not null default 'enrolled' check(academic_status in ('enrolled','graduated','withdrawn')),
  active boolean not null default true,
  unique(institution_id,admission_number),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.students enable row level security;
revoke all on public.students from public,anon,authenticated;
create index students_institution on public.students(institution_id,created_at desc);
create trigger touch_students before update on public.students for each row execute function public.touch_updated_at();

create table public.guardians (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  name text not null,
  phone text,
  email text,
  email_consent boolean not null default false,
  whatsapp_consent boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.guardians enable row level security;
revoke all on public.guardians from public,anon,authenticated;
create index guardians_institution on public.guardians(institution_id,created_at desc);
create trigger touch_guardians before update on public.guardians for each row execute function public.touch_updated_at();

create table public.student_guardians (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  student_id uuid not null,
  foreign key (student_id,institution_id) references public.students(id,institution_id),
  guardian_id uuid not null,
  foreign key (guardian_id,institution_id) references public.guardians(id,institution_id),
  relationship text,
  unique(student_id,guardian_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.student_guardians enable row level security;
revoke all on public.student_guardians from public,anon,authenticated;
create index student_guardians_institution on public.student_guardians(institution_id,created_at desc);
create trigger touch_student_guardians before update on public.student_guardians for each row execute function public.touch_updated_at();

create table public.student_enrollments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  student_id uuid not null,
  foreign key (student_id,institution_id) references public.students(id,institution_id),
  batch_id uuid not null,
  foreign key (batch_id,institution_id) references public.batches(id,institution_id),
  starts_on date not null,
  ends_on date check(ends_on>=starts_on),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.student_enrollments enable row level security;
revoke all on public.student_enrollments from public,anon,authenticated;
create index student_enrollments_institution on public.student_enrollments(institution_id,created_at desc);
create trigger touch_student_enrollments before update on public.student_enrollments for each row execute function public.touch_updated_at();

create table public.staff_assignments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  staff_id uuid not null,
  foreign key (staff_id,institution_id) references public.staff(id,institution_id),
  batch_id uuid not null,
  foreign key (batch_id,institution_id) references public.batches(id,institution_id),
  subject_id uuid not null,
  foreign key (subject_id,institution_id) references public.subjects(id,institution_id),
  active boolean not null default true,
  unique(staff_id,batch_id,subject_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.staff_assignments enable row level security;
revoke all on public.staff_assignments from public,anon,authenticated;
create index staff_assignments_institution on public.staff_assignments(institution_id,created_at desc);
create trigger touch_staff_assignments before update on public.staff_assignments for each row execute function public.touch_updated_at();

create table public.staff_contact_preferences (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  staff_id uuid not null,
  foreign key (staff_id,institution_id) references public.staff(id,institution_id),
  channel text not null check(channel in ('email','whatsapp')),
  consent boolean not null default false,
  consent_at timestamptz,
  unique(staff_id,channel),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.staff_contact_preferences enable row level security;
revoke all on public.staff_contact_preferences from public,anon,authenticated;
create index staff_contact_preferences_institution on public.staff_contact_preferences(institution_id,created_at desc);
create trigger touch_staff_contact_preferences before update on public.staff_contact_preferences for each row execute function public.touch_updated_at();

create table public.syllabi (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  academic_year_id uuid not null,
  foreign key (academic_year_id,institution_id) references public.academic_years(id,institution_id),
  class_id uuid not null,
  foreign key (class_id,institution_id) references public.classes(id,institution_id),
  subject_id uuid not null,
  foreign key (subject_id,institution_id) references public.subjects(id,institution_id),
  name text not null,
  unique(academic_year_id,class_id,subject_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.syllabi enable row level security;
revoke all on public.syllabi from public,anon,authenticated;
create index syllabi_institution on public.syllabi(institution_id,created_at desc);
create trigger touch_syllabi before update on public.syllabi for each row execute function public.touch_updated_at();

create table public.chapters (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  syllabus_id uuid not null,
  foreign key (syllabus_id,institution_id) references public.syllabi(id,institution_id),
  name text not null,
  position int not null default 1 check(position>0),
  unique(syllabus_id,name),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.chapters enable row level security;
revoke all on public.chapters from public,anon,authenticated;
create index chapters_institution on public.chapters(institution_id,created_at desc);
create trigger touch_chapters before update on public.chapters for each row execute function public.touch_updated_at();

create table public.topics (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  chapter_id uuid not null,
  foreign key (chapter_id,institution_id) references public.chapters(id,institution_id),
  name text not null,
  description text,
  estimated_minutes int not null default 45 check(estimated_minutes>0),
  weight numeric not null default 1 check(weight>0),
  unique(chapter_id,name),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.topics enable row level security;
revoke all on public.topics from public,anon,authenticated;
create index topics_institution on public.topics(institution_id,created_at desc);
create trigger touch_topics before update on public.topics for each row execute function public.touch_updated_at();

create table public.subtopics (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  topic_id uuid not null,
  foreign key (topic_id,institution_id) references public.topics(id,institution_id),
  name text not null,
  description text,
  estimated_minutes int not null default 15 check(estimated_minutes>0),
  weight numeric not null default 1 check(weight>0),
  unique(topic_id,name),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.subtopics enable row level security;
revoke all on public.subtopics from public,anon,authenticated;
create index subtopics_institution on public.subtopics(institution_id,created_at desc);
create trigger touch_subtopics before update on public.subtopics for each row execute function public.touch_updated_at();

create table public.syllabus_targets (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  staff_assignment_id uuid not null,
  foreign key (staff_assignment_id,institution_id) references public.staff_assignments(id,institution_id),
  target_on date not null,
  target_completion numeric not null check(target_completion between 0 and 100),
  unique(staff_assignment_id,target_on),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.syllabus_targets enable row level security;
revoke all on public.syllabus_targets from public,anon,authenticated;
create index syllabus_targets_institution on public.syllabus_targets(institution_id,created_at desc);
create trigger touch_syllabus_targets before update on public.syllabus_targets for each row execute function public.touch_updated_at();

create table public.topic_progress (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  staff_assignment_id uuid not null,
  foreign key (staff_assignment_id,institution_id) references public.staff_assignments(id,institution_id),
  topic_id uuid not null,
  foreign key (topic_id,institution_id) references public.topics(id,institution_id),
  subtopic_id uuid,
  foreign key (subtopic_id,institution_id) references public.subtopics(id,institution_id),
  target_starts_on date,
  target_on date,
  actual_starts_on date,
  completed_on date,
  completion numeric not null default 0 check(completion between 0 and 100),
  status text not null default 'not_started' check(status in ('not_started','in_progress','completed','revision_required','delayed')),
  unique nulls not distinct(staff_assignment_id,topic_id,subtopic_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.topic_progress enable row level security;
revoke all on public.topic_progress from public,anon,authenticated;
create index topic_progress_institution on public.topic_progress(institution_id,created_at desc);
create trigger touch_topic_progress before update on public.topic_progress for each row execute function public.touch_updated_at();

create table public.syllabus_progress_history (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  progress_id uuid not null,
  foreign key (progress_id,institution_id) references public.topic_progress(id,institution_id),
  completion numeric not null,
  status text not null,
  actor_id uuid,
  created_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.syllabus_progress_history enable row level security;
revoke all on public.syllabus_progress_history from public,anon,authenticated;
create index syllabus_progress_history_institution on public.syllabus_progress_history(institution_id,created_at desc);

create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  batch_id uuid,
  foreign key (batch_id,institution_id) references public.batches(id,institution_id),
  title text not null,
  event_type text not null check(event_type in ('meeting','holiday','assessment','deadline','other')),
  starts_at timestamptz not null,
  ends_at timestamptz not null check(ends_at>starts_at),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.calendar_events enable row level security;
revoke all on public.calendar_events from public,anon,authenticated;
create index calendar_events_institution on public.calendar_events(institution_id,created_at desc);
create trigger touch_calendar_events before update on public.calendar_events for each row execute function public.touch_updated_at();

create table public.timetable_entries (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  staff_assignment_id uuid not null,
  foreign key (staff_assignment_id,institution_id) references public.staff_assignments(id,institution_id),
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null check(ends_at>starts_at and ends_at<=starts_at+interval '24 hours'),
  status text not null default 'scheduled' check(status in ('scheduled','rescheduled','cancelled')),
  recurrence_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.timetable_entries enable row level security;
revoke all on public.timetable_entries from public,anon,authenticated;
create index timetable_entries_institution on public.timetable_entries(institution_id,created_at desc);
create trigger touch_timetable_entries before update on public.timetable_entries for each row execute function public.touch_updated_at();

create table public.timetable_history (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  timetable_id uuid not null,
  foreign key (timetable_id,institution_id) references public.timetable_entries(id,institution_id),
  previous_start timestamptz not null,
  previous_end timestamptz not null,
  status text not null,
  actor_id uuid,
  created_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.timetable_history enable row level security;
revoke all on public.timetable_history from public,anon,authenticated;
create index timetable_history_institution on public.timetable_history(institution_id,created_at desc);

create table public.class_sessions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  staff_assignment_id uuid not null,
  foreign key (staff_assignment_id,institution_id) references public.staff_assignments(id,institution_id),
  timetable_id uuid,
  foreign key (timetable_id,institution_id) references public.timetable_entries(id,institution_id),
  date date not null,
  actual_start timestamptz,
  actual_end timestamptz,
  duration_minutes int not null check(duration_minutes between 1 and 1440),
  status text not null default 'draft' check(status in ('draft','completed')),
  notes text,
  revision boolean not null default false,
  request_id uuid not null unique,
  unique(timetable_id),
  check(actual_end is null or actual_start is not null and actual_end>actual_start),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.class_sessions enable row level security;
revoke all on public.class_sessions from public,anon,authenticated;
create index class_sessions_institution on public.class_sessions(institution_id,created_at desc);
create trigger touch_class_sessions before update on public.class_sessions for each row execute function public.touch_updated_at();

create table public.session_topics (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  session_id uuid not null,
  foreign key (session_id,institution_id) references public.class_sessions(id,institution_id),
  topic_id uuid not null,
  foreign key (topic_id,institution_id) references public.topics(id,institution_id),
  revision boolean not null default false,
  unique(session_id,topic_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.session_topics enable row level security;
revoke all on public.session_topics from public,anon,authenticated;
create index session_topics_institution on public.session_topics(institution_id,created_at desc);
create trigger touch_session_topics before update on public.session_topics for each row execute function public.touch_updated_at();

create table public.session_subtopics (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  session_id uuid not null,
  foreign key (session_id,institution_id) references public.class_sessions(id,institution_id),
  subtopic_id uuid not null,
  foreign key (subtopic_id,institution_id) references public.subtopics(id,institution_id),
  revision boolean not null default false,
  unique(session_id,subtopic_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.session_subtopics enable row level security;
revoke all on public.session_subtopics from public,anon,authenticated;
create index session_subtopics_institution on public.session_subtopics(institution_id,created_at desc);
create trigger touch_session_subtopics before update on public.session_subtopics for each row execute function public.touch_updated_at();

create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  session_id uuid not null,
  foreign key (session_id,institution_id) references public.class_sessions(id,institution_id),
  student_id uuid not null,
  foreign key (student_id,institution_id) references public.students(id,institution_id),
  status text not null check(status in ('present','absent','late','excused')),
  remarks text,
  unique(session_id,student_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.attendance_records enable row level security;
revoke all on public.attendance_records from public,anon,authenticated;
create index attendance_records_institution on public.attendance_records(institution_id,created_at desc);
create trigger touch_attendance_records before update on public.attendance_records for each row execute function public.touch_updated_at();

create table public.student_observations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  session_id uuid not null,
  foreign key (session_id,institution_id) references public.class_sessions(id,institution_id),
  student_id uuid not null,
  foreign key (student_id,institution_id) references public.students(id,institution_id),
  attentiveness text check(attentiveness in ('highly_attentive','attentive','moderately_attentive','requires_attention','not_observed')),
  participation text check(participation in ('active','moderate','limited','not_observed')),
  understanding text check(understanding in ('demonstrated_understanding','requires_practice','requires_revision','not_assessed')),
  completed_classwork boolean,
  needs_support boolean,
  follow_up boolean,
  remarks text,
  unique(session_id,student_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.student_observations enable row level security;
revoke all on public.student_observations from public,anon,authenticated;
create index student_observations_institution on public.student_observations(institution_id,created_at desc);
create trigger touch_student_observations before update on public.student_observations for each row execute function public.touch_updated_at();

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  staff_assignment_id uuid not null,
  foreign key (staff_assignment_id,institution_id) references public.staff_assignments(id,institution_id),
  title text not null,
  assigned_on date not null,
  due_on date not null check(due_on>=assigned_on),
  max_marks numeric check(max_marks>0),
  description text,
  instructions text,
  attachment_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.assignments enable row level security;
revoke all on public.assignments from public,anon,authenticated;
create index assignments_institution on public.assignments(institution_id,created_at desc);
create trigger touch_assignments before update on public.assignments for each row execute function public.touch_updated_at();

create table public.assignment_topics (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  assignment_id uuid not null,
  foreign key (assignment_id,institution_id) references public.assignments(id,institution_id),
  topic_id uuid not null,
  foreign key (topic_id,institution_id) references public.topics(id,institution_id),
  unique(assignment_id,topic_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.assignment_topics enable row level security;
revoke all on public.assignment_topics from public,anon,authenticated;
create index assignment_topics_institution on public.assignment_topics(institution_id,created_at desc);
create trigger touch_assignment_topics before update on public.assignment_topics for each row execute function public.touch_updated_at();

create table public.assignment_submissions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  assignment_id uuid not null,
  foreign key (assignment_id,institution_id) references public.assignments(id,institution_id),
  student_id uuid not null,
  foreign key (student_id,institution_id) references public.students(id,institution_id),
  status text not null check(status in ('submitted','not_submitted','late','excused','under_review','evaluated')),
  marks numeric check(marks>=0),
  feedback text,
  unique(assignment_id,student_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.assignment_submissions enable row level security;
revoke all on public.assignment_submissions from public,anon,authenticated;
create index assignment_submissions_institution on public.assignment_submissions(institution_id,created_at desc);
create trigger touch_assignment_submissions before update on public.assignment_submissions for each row execute function public.touch_updated_at();

create table public.assessments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  staff_assignment_id uuid not null,
  foreign key (staff_assignment_id,institution_id) references public.staff_assignments(id,institution_id),
  title text not null,
  assessment_type text not null check(assessment_type in ('weekly_test','unit_test','quiz','assignment_assessment','monthly_test','revision_test','model_examination','term_examination')),
  assessment_on date not null,
  max_marks numeric not null check(max_marks>0),
  pass_marks numeric not null check(pass_marks>=0 and pass_marks<=max_marks),
  instructions text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.assessments enable row level security;
revoke all on public.assessments from public,anon,authenticated;
create index assessments_institution on public.assessments(institution_id,created_at desc);
create trigger touch_assessments before update on public.assessments for each row execute function public.touch_updated_at();

create table public.assessment_topics (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  assessment_id uuid not null,
  foreign key (assessment_id,institution_id) references public.assessments(id,institution_id),
  topic_id uuid not null,
  foreign key (topic_id,institution_id) references public.topics(id,institution_id),
  unique(assessment_id,topic_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.assessment_topics enable row level security;
revoke all on public.assessment_topics from public,anon,authenticated;
create index assessment_topics_institution on public.assessment_topics(institution_id,created_at desc);
create trigger touch_assessment_topics before update on public.assessment_topics for each row execute function public.touch_updated_at();

create table public.assessment_questions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  assessment_id uuid not null,
  foreign key (assessment_id,institution_id) references public.assessments(id,institution_id),
  topic_id uuid,
  foreign key (topic_id,institution_id) references public.topics(id,institution_id),
  question_number int not null check(question_number>0),
  max_marks numeric not null check(max_marks>0),
  unique(assessment_id,question_number),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.assessment_questions enable row level security;
revoke all on public.assessment_questions from public,anon,authenticated;
create index assessment_questions_institution on public.assessment_questions(institution_id,created_at desc);
create trigger touch_assessment_questions before update on public.assessment_questions for each row execute function public.touch_updated_at();

create table public.assessment_scores (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  assessment_id uuid not null,
  foreign key (assessment_id,institution_id) references public.assessments(id,institution_id),
  student_id uuid not null,
  foreign key (student_id,institution_id) references public.students(id,institution_id),
  status text not null check(status in ('evaluated','absent','not_evaluated')),
  marks numeric check(marks>=0),
  feedback text,
  draft boolean not null default true,
  check((status='evaluated')=(marks is not null)),
  unique(assessment_id,student_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.assessment_scores enable row level security;
revoke all on public.assessment_scores from public,anon,authenticated;
create index assessment_scores_institution on public.assessment_scores(institution_id,created_at desc);
create trigger touch_assessment_scores before update on public.assessment_scores for each row execute function public.touch_updated_at();

create table public.assessment_question_scores (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  score_id uuid not null,
  foreign key (score_id,institution_id) references public.assessment_scores(id,institution_id),
  question_id uuid not null,
  foreign key (question_id,institution_id) references public.assessment_questions(id,institution_id),
  marks numeric not null check(marks>=0),
  unique(score_id,question_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.assessment_question_scores enable row level security;
revoke all on public.assessment_question_scores from public,anon,authenticated;
create index assessment_question_scores_institution on public.assessment_question_scores(institution_id,created_at desc);
create trigger touch_assessment_question_scores before update on public.assessment_question_scores for each row execute function public.touch_updated_at();

create table public.generated_reports (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  report_type text not null,
  title text not null,
  subject_id uuid,
  storage_path text not null unique,
  requested_by uuid not null,
  filters jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.generated_reports enable row level security;
revoke all on public.generated_reports from public,anon,authenticated;
create index generated_reports_institution on public.generated_reports(institution_id,created_at desc);
create trigger touch_generated_reports before update on public.generated_reports for each row execute function public.touch_updated_at();

create table public.report_templates (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  name text not null,
  options jsonb not null default '{}',
  unique(institution_id,name),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.report_templates enable row level security;
revoke all on public.report_templates from public,anon,authenticated;
create index report_templates_institution on public.report_templates(institution_id,created_at desc);
create trigger touch_report_templates before update on public.report_templates for each row execute function public.touch_updated_at();

create table public.report_access_logs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  report_id uuid not null,
  foreign key (report_id,institution_id) references public.generated_reports(id,institution_id),
  user_id uuid not null,
  created_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.report_access_logs enable row level security;
revoke all on public.report_access_logs from public,anon,authenticated;
create index report_access_logs_institution on public.report_access_logs(institution_id,created_at desc);

create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  user_id uuid not null,
  title text not null,
  summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.ai_conversations enable row level security;
revoke all on public.ai_conversations from public,anon,authenticated;
create index ai_conversations_institution on public.ai_conversations(institution_id,created_at desc);
create trigger touch_ai_conversations before update on public.ai_conversations for each row execute function public.touch_updated_at();

create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  conversation_id uuid not null,
  foreign key (conversation_id,institution_id) references public.ai_conversations(id,institution_id),
  role text not null check(role in ('user','assistant')),
  body text not null,
  sources jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.ai_messages enable row level security;
revoke all on public.ai_messages from public,anon,authenticated;
create index ai_messages_institution on public.ai_messages(institution_id,created_at desc);
create trigger touch_ai_messages before update on public.ai_messages for each row execute function public.touch_updated_at();

create table public.ai_agent_runs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  agent text not null check(agent in ('performance','assistant','communication')),
  user_id uuid not null,
  status text not null check(status in ('running','completed','failed','awaiting_approval')),
  request_id uuid not null,
  details jsonb,
  unique(user_id,agent,request_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.ai_agent_runs enable row level security;
revoke all on public.ai_agent_runs from public,anon,authenticated;
create index ai_agent_runs_institution on public.ai_agent_runs(institution_id,created_at desc);
create trigger touch_ai_agent_runs before update on public.ai_agent_runs for each row execute function public.touch_updated_at();

create table public.ai_tool_execution_logs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  run_id uuid not null,
  foreign key (run_id,institution_id) references public.ai_agent_runs(id,institution_id),
  tool text not null,
  result_count int not null default 0,
  status text not null,
  created_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.ai_tool_execution_logs enable row level security;
revoke all on public.ai_tool_execution_logs from public,anon,authenticated;
create index ai_tool_execution_logs_institution on public.ai_tool_execution_logs(institution_id,created_at desc);

create table public.ai_analysis_results (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  run_id uuid not null,
  foreign key (run_id,institution_id) references public.ai_agent_runs(id,institution_id),
  filters jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.ai_analysis_results enable row level security;
revoke all on public.ai_analysis_results from public,anon,authenticated;
create index ai_analysis_results_institution on public.ai_analysis_results(institution_id,created_at desc);
create trigger touch_ai_analysis_results before update on public.ai_analysis_results for each row execute function public.touch_updated_at();

create table public.ai_analysis_evidence (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  analysis_id uuid not null,
  foreign key (analysis_id,institution_id) references public.ai_analysis_results(id,institution_id),
  evidence_key text not null,
  value jsonb not null,
  unique(analysis_id,evidence_key),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.ai_analysis_evidence enable row level security;
revoke all on public.ai_analysis_evidence from public,anon,authenticated;
create index ai_analysis_evidence_institution on public.ai_analysis_evidence(institution_id,created_at desc);
create trigger touch_ai_analysis_evidence before update on public.ai_analysis_evidence for each row execute function public.touch_updated_at();

create table public.academic_interventions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  student_id uuid not null,
  foreign key (student_id,institution_id) references public.students(id,institution_id),
  staff_id uuid not null,
  foreign key (staff_id,institution_id) references public.staff(id,institution_id),
  issue text not null,
  evidence text,
  action text not null,
  target_on date not null,
  followup_on date,
  status text not null check(status in ('proposed','approved','in_progress','completed','follow_up_required')),
  outcome text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.academic_interventions enable row level security;
revoke all on public.academic_interventions from public,anon,authenticated;
create index academic_interventions_institution on public.academic_interventions(institution_id,created_at desc);
create trigger touch_academic_interventions before update on public.academic_interventions for each row execute function public.touch_updated_at();

create table public.intervention_followups (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  intervention_id uuid not null,
  foreign key (intervention_id,institution_id) references public.academic_interventions(id,institution_id),
  followup_on date not null,
  outcome text not null,
  measures jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.intervention_followups enable row level security;
revoke all on public.intervention_followups from public,anon,authenticated;
create index intervention_followups_institution on public.intervention_followups(institution_id,created_at desc);
create trigger touch_intervention_followups before update on public.intervention_followups for each row execute function public.touch_updated_at();

create table public.academic_thresholds (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  metric text not null,
  threshold numeric not null,
  unique(institution_id,metric),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.academic_thresholds enable row level security;
revoke all on public.academic_thresholds from public,anon,authenticated;
create index academic_thresholds_institution on public.academic_thresholds(institution_id,created_at desc);
create trigger touch_academic_thresholds before update on public.academic_thresholds for each row execute function public.touch_updated_at();

create table public.ai_usage_logs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  run_id uuid not null,
  foreign key (run_id,institution_id) references public.ai_agent_runs(id,institution_id),
  user_id uuid not null,
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  estimated_usd numeric not null default 0,
  created_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.ai_usage_logs enable row level security;
revoke all on public.ai_usage_logs from public,anon,authenticated;
create index ai_usage_logs_institution on public.ai_usage_logs(institution_id,created_at desc);

create table public.communication_campaigns (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  title text not null,
  user_id uuid not null,
  status text not null default 'awaiting_approval' check(status in ('awaiting_approval','approved','scheduled','queued','sent','cancelled','failed')),
  content_hash text not null,
  next_run_at timestamptz,
  queued_at timestamptz,
  recurring_days int check(recurring_days between 1 and 365),
  unique(id,content_hash),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.communication_campaigns enable row level security;
revoke all on public.communication_campaigns from public,anon,authenticated;
create index communication_campaigns_institution on public.communication_campaigns(institution_id,created_at desc);
create trigger touch_communication_campaigns before update on public.communication_campaigns for each row execute function public.touch_updated_at();

create table public.communication_recipients (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  campaign_id uuid not null,
  foreign key (campaign_id,institution_id) references public.communication_campaigns(id,institution_id),
  staff_id uuid,
  foreign key (staff_id,institution_id) references public.staff(id,institution_id),
  student_id uuid,
  foreign key (student_id,institution_id) references public.students(id,institution_id),
  channel text not null check(channel in ('email','whatsapp')),
  recipient_key uuid not null,
  destination text not null,
  subject text,
  body text not null,
  template_name text,
  template_language text,
  template_variables jsonb,
  report_id uuid,
  foreign key (report_id,institution_id) references public.generated_reports(id,institution_id),
  unique(campaign_id,recipient_key,channel),
  check(num_nonnulls(staff_id,student_id)=1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.communication_recipients enable row level security;
revoke all on public.communication_recipients from public,anon,authenticated;
create index communication_recipients_institution on public.communication_recipients(institution_id,created_at desc);
create trigger touch_communication_recipients before update on public.communication_recipients for each row execute function public.touch_updated_at();

create table public.communication_drafts (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  campaign_id uuid not null,
  foreign key (campaign_id,institution_id) references public.communication_campaigns(id,institution_id),
  content_hash text not null,
  intent jsonb not null,
  unique(campaign_id,content_hash),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.communication_drafts enable row level security;
revoke all on public.communication_drafts from public,anon,authenticated;
create index communication_drafts_institution on public.communication_drafts(institution_id,created_at desc);
create trigger touch_communication_drafts before update on public.communication_drafts for each row execute function public.touch_updated_at();

create table public.communication_approvals (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  campaign_id uuid not null,
  foreign key (campaign_id,institution_id) references public.communication_campaigns(id,institution_id),
  approver_id uuid not null,
  content_hash text not null,
  unique(campaign_id,content_hash),
  foreign key(campaign_id,content_hash) references public.communication_campaigns(id,content_hash),
  created_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.communication_approvals enable row level security;
revoke all on public.communication_approvals from public,anon,authenticated;
create index communication_approvals_institution on public.communication_approvals(institution_id,created_at desc);

create table public.communication_templates (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  name text not null,
  channel text not null check(channel in ('email','whatsapp')),
  provider_name text,
  language text,
  subject text,
  body text not null,
  active boolean not null default true,
  unique(institution_id,channel,name),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.communication_templates enable row level security;
revoke all on public.communication_templates from public,anon,authenticated;
create index communication_templates_institution on public.communication_templates(institution_id,created_at desc);
create trigger touch_communication_templates before update on public.communication_templates for each row execute function public.touch_updated_at();

create table public.communication_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  campaign_id uuid not null,
  foreign key (campaign_id,institution_id) references public.communication_campaigns(id,institution_id),
  recipient_id uuid not null,
  foreign key (recipient_id,institution_id) references public.communication_recipients(id,institution_id),
  occurrence timestamptz not null,
  channel text not null,
  provider_id text,
  status text not null check(status in ('queued','sending','sent','delivered','read','failed','bounced','cancelled','uncertain')),
  attempts int not null default 0,
  tried_at timestamptz,
  error text,
  unique(recipient_id,occurrence),
  unique(channel,provider_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.communication_delivery_logs enable row level security;
revoke all on public.communication_delivery_logs from public,anon,authenticated;
create index communication_delivery_logs_institution on public.communication_delivery_logs(institution_id,created_at desc);
create trigger touch_communication_delivery_logs before update on public.communication_delivery_logs for each row execute function public.touch_updated_at();

create table public.notification_schedules (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  campaign_id uuid not null,
  foreign key (campaign_id,institution_id) references public.communication_campaigns(id,institution_id),
  timezone text not null,
  interval_days int not null check(interval_days between 1 and 365),
  active boolean not null default true,
  unique(campaign_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.notification_schedules enable row level security;
revoke all on public.notification_schedules from public,anon,authenticated;
create index notification_schedules_institution on public.notification_schedules(institution_id,created_at desc);
create trigger touch_notification_schedules before update on public.notification_schedules for each row execute function public.touch_updated_at();

create table public.notification_preferences (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  user_id uuid not null,
  category text not null,
  enabled boolean not null default true,
  unique(user_id,category),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.notification_preferences enable row level security;
revoke all on public.notification_preferences from public,anon,authenticated;
create index notification_preferences_institution on public.notification_preferences(institution_id,created_at desc);
create trigger touch_notification_preferences before update on public.notification_preferences for each row execute function public.touch_updated_at();

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  staff_id uuid,
  foreign key (staff_id,institution_id) references public.staff(id,institution_id),
  title text not null,
  body text not null,
  published_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.notifications enable row level security;
revoke all on public.notifications from public,anon,authenticated;
create index notifications_institution on public.notifications(institution_id,created_at desc);
create trigger touch_notifications before update on public.notifications for each row execute function public.touch_updated_at();

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  actor_id uuid,
  table_name text not null,
  action text not null,
  record_id uuid not null,
  changes jsonb,
  created_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.audit_logs enable row level security;
revoke all on public.audit_logs from public,anon,authenticated;
create index audit_logs_institution on public.audit_logs(institution_id,created_at desc);

create table public.system_activity_logs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  actor_id uuid,
  action text not null,
  details jsonb,
  created_at timestamptz not null default now(),
  unique(id,institution_id)
);
alter table public.system_activity_logs enable row level security;
revoke all on public.system_activity_logs from public,anon,authenticated;
create index system_activity_logs_institution on public.system_activity_logs(institution_id,created_at desc);

create table public.provider_webhook_events(
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_key text not null,
  provider_id text not null,
  delivery_status text not null,
  applied_at timestamptz,
  created_at timestamptz not null default now(),
  unique(provider,event_key)
);
alter table public.provider_webhook_events enable row level security;
revoke all on public.provider_webhook_events from public,anon,authenticated;
create unique index current_student_enrollment on public.student_enrollments(student_id) where ends_on is null;
create index enrollment_batch_period on public.student_enrollments(batch_id,starts_on,ends_on);
create index staff_assignment_scope on public.staff_assignments(staff_id,batch_id) where active;
create index schedule_by_assignment on public.timetable_entries(staff_assignment_id,starts_at,ends_at) where status <> 'cancelled';
create index sessions_by_assignment on public.class_sessions(staff_assignment_id,date);
create index attendance_by_student on public.attendance_records(student_id,session_id);
create index scores_by_student on public.assessment_scores(student_id,assessment_id);
create index submissions_by_student on public.assignment_submissions(student_id,assignment_id);
create index queued_campaigns on public.communication_campaigns(status,next_run_at) where status in('approved','scheduled','queued');
create index delivery_work on public.communication_delivery_logs(campaign_id,status);
commit;

-- =============================================================================
-- Migration: 202611270002_access.sql
-- =============================================================================
begin;
create function public.current_actor()
returns table(institution_id uuid, role text, staff_id uuid, display_name text)
language sql stable security definer set search_path='' as $$
  select p.institution_id,r.role,p.staff_id,p.display_name
  from public.profiles p join public.user_roles r on r.profile_id=p.id
  left join public.staff s on s.id=p.staff_id
  where p.user_id=auth.uid() and p.active
    and (r.role='admin' or (p.staff_id is not null and s.active))
$$;
create function public.actor_institution() returns uuid language sql stable security definer set search_path='' as $$
  select institution_id from public.current_actor()
$$;
create function public.actor_staff() returns uuid language sql stable security definer set search_path='' as $$
  select staff_id from public.current_actor()
$$;
create function public.actor_admin() returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select role='admin' from public.current_actor()),false)
$$;
create function public.can_batch(target uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.staff_assignments a where a.batch_id=target and a.active and a.staff_id=public.actor_staff())
$$;
create function public.can_teach(target uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.staff_assignments a where a.id=target and a.institution_id=public.actor_institution()
    and (public.actor_admin() or a.active and a.staff_id=public.actor_staff()))
$$;
do $$
declare f regprocedure;
begin
  foreach f in array array['public.current_actor()'::regprocedure,'public.actor_institution()'::regprocedure,'public.actor_staff()'::regprocedure,
    'public.actor_admin()'::regprocedure,'public.can_batch(uuid)'::regprocedure,'public.can_teach(uuid)'::regprocedure]
  loop
    execute format('revoke all on function %s from public,anon,authenticated',f);
    execute format('grant execute on function %s to authenticated',f);
  end loop;
end $$;
grant select on public.institutions to authenticated;
create policy members_read on public.institutions for select to authenticated using (id=(select public.actor_institution()));
grant select on public.staff to authenticated;
create policy read_staff on public.staff for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (id=(select public.actor_staff()))));
grant insert, update on public.staff to authenticated;
create policy insert_staff on public.staff for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_staff on public.staff for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.profiles to authenticated;
create policy read_profiles on public.profiles for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.user_roles to authenticated;
create policy read_user_roles on public.user_roles for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.role_permissions to authenticated;
create policy read_role_permissions on public.role_permissions for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant insert, update on public.role_permissions to authenticated;
create policy insert_role_permissions on public.role_permissions for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_role_permissions on public.role_permissions for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.academic_years to authenticated;
create policy read_academic_years on public.academic_years for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.batches b where b.academic_year_id=academic_years.id))));
grant insert, update on public.academic_years to authenticated;
create policy insert_academic_years on public.academic_years for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_academic_years on public.academic_years for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.academic_terms to authenticated;
create policy read_academic_terms on public.academic_terms for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.academic_years y where y.id=academic_terms.academic_year_id))));
grant insert, update on public.academic_terms to authenticated;
create policy insert_academic_terms on public.academic_terms for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_academic_terms on public.academic_terms for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.institution_settings to authenticated;
create policy read_institution_settings on public.institution_settings for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (true)));
grant insert, update on public.institution_settings to authenticated;
create policy insert_institution_settings on public.institution_settings for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_institution_settings on public.institution_settings for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.classes to authenticated;
create policy read_classes on public.classes for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.batches b where b.class_id=classes.id))));
grant insert, update on public.classes to authenticated;
create policy insert_classes on public.classes for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_classes on public.classes for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.subjects to authenticated;
create policy read_subjects on public.subjects for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.staff_assignments a where a.subject_id=subjects.id))));
grant insert, update on public.subjects to authenticated;
create policy insert_subjects on public.subjects for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_subjects on public.subjects for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.batches to authenticated;
create policy read_batches on public.batches for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_batch(id))));
grant insert, update on public.batches to authenticated;
create policy insert_batches on public.batches for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_batches on public.batches for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.class_subjects to authenticated;
create policy read_class_subjects on public.class_subjects for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant insert, update on public.class_subjects to authenticated;
create policy insert_class_subjects on public.class_subjects for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_class_subjects on public.class_subjects for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.students to authenticated;
create policy read_students on public.students for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_batch(batch_id) or exists(select 1 from public.student_enrollments e where e.student_id=students.id))));
grant insert, update on public.students to authenticated;
create policy insert_students on public.students for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_students on public.students for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.guardians to authenticated;
create policy read_guardians on public.guardians for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant insert, update on public.guardians to authenticated;
create policy insert_guardians on public.guardians for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_guardians on public.guardians for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.student_guardians to authenticated;
create policy read_student_guardians on public.student_guardians for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant insert, update on public.student_guardians to authenticated;
create policy insert_student_guardians on public.student_guardians for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_student_guardians on public.student_guardians for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.student_enrollments to authenticated;
create policy read_student_enrollments on public.student_enrollments for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_batch(batch_id))));
grant select on public.staff_assignments to authenticated;
create policy read_staff_assignments on public.staff_assignments for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (active and staff_id=(select public.actor_staff()))));
grant insert, update on public.staff_assignments to authenticated;
create policy insert_staff_assignments on public.staff_assignments for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_staff_assignments on public.staff_assignments for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.staff_contact_preferences to authenticated;
create policy read_staff_contact_preferences on public.staff_contact_preferences for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant insert, update on public.staff_contact_preferences to authenticated;
create policy insert_staff_contact_preferences on public.staff_contact_preferences for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_staff_contact_preferences on public.staff_contact_preferences for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.syllabi to authenticated;
create policy read_syllabi on public.syllabi for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.staff_assignments a join public.batches b on b.id=a.batch_id where a.subject_id=syllabi.subject_id and b.class_id=syllabi.class_id and b.academic_year_id=syllabi.academic_year_id))));
grant insert, update on public.syllabi to authenticated;
create policy insert_syllabi on public.syllabi for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_syllabi on public.syllabi for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.chapters to authenticated;
create policy read_chapters on public.chapters for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.syllabi s where s.id=chapters.syllabus_id))));
grant insert, update on public.chapters to authenticated;
create policy insert_chapters on public.chapters for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_chapters on public.chapters for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.topics to authenticated;
create policy read_topics on public.topics for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.chapters c where c.id=topics.chapter_id))));
grant insert, update on public.topics to authenticated;
create policy insert_topics on public.topics for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_topics on public.topics for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.subtopics to authenticated;
create policy read_subtopics on public.subtopics for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.topics t where t.id=subtopics.topic_id))));
grant insert, update on public.subtopics to authenticated;
create policy insert_subtopics on public.subtopics for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_subtopics on public.subtopics for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.syllabus_targets to authenticated;
create policy read_syllabus_targets on public.syllabus_targets for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_teach(staff_assignment_id))));
grant insert, update on public.syllabus_targets to authenticated;
create policy insert_syllabus_targets on public.syllabus_targets for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_syllabus_targets on public.syllabus_targets for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.topic_progress to authenticated;
create policy read_topic_progress on public.topic_progress for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_teach(staff_assignment_id))));
grant insert, update on public.topic_progress to authenticated;
create policy insert_topic_progress on public.topic_progress for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_teach(staff_assignment_id))));
create policy update_topic_progress on public.topic_progress for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_teach(staff_assignment_id)))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_teach(staff_assignment_id))));
grant select on public.syllabus_progress_history to authenticated;
create policy read_syllabus_progress_history on public.syllabus_progress_history for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.topic_progress p where p.id=syllabus_progress_history.progress_id))));
grant select on public.calendar_events to authenticated;
create policy read_calendar_events on public.calendar_events for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (batch_id is null or public.can_batch(batch_id))));
grant insert, update on public.calendar_events to authenticated;
create policy insert_calendar_events on public.calendar_events for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_calendar_events on public.calendar_events for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.timetable_entries to authenticated;
create policy read_timetable_entries on public.timetable_entries for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_teach(staff_assignment_id))));
grant insert, update on public.timetable_entries to authenticated;
create policy insert_timetable_entries on public.timetable_entries for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_timetable_entries on public.timetable_entries for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.timetable_history to authenticated;
create policy read_timetable_history on public.timetable_history for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.class_sessions to authenticated;
create policy read_class_sessions on public.class_sessions for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_teach(staff_assignment_id))));
grant select on public.session_topics to authenticated;
create policy read_session_topics on public.session_topics for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.class_sessions s where s.id=session_topics.session_id))));
grant select on public.session_subtopics to authenticated;
create policy read_session_subtopics on public.session_subtopics for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.class_sessions s where s.id=session_subtopics.session_id))));
grant select on public.attendance_records to authenticated;
create policy read_attendance_records on public.attendance_records for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.class_sessions s where s.id=attendance_records.session_id))));
grant select on public.student_observations to authenticated;
create policy read_student_observations on public.student_observations for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.class_sessions s where s.id=student_observations.session_id))));
grant select on public.assignments to authenticated;
create policy read_assignments on public.assignments for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_teach(staff_assignment_id))));
grant insert, update on public.assignments to authenticated;
create policy insert_assignments on public.assignments for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_teach(staff_assignment_id))));
create policy update_assignments on public.assignments for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_teach(staff_assignment_id)))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_teach(staff_assignment_id))));
grant select on public.assignment_topics to authenticated;
create policy read_assignment_topics on public.assignment_topics for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assignments p where p.id=assignment_topics.assignment_id))));
grant insert, update on public.assignment_topics to authenticated;
create policy insert_assignment_topics on public.assignment_topics for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assignments p where p.id=assignment_topics.assignment_id))));
create policy update_assignment_topics on public.assignment_topics for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assignments p where p.id=assignment_topics.assignment_id)))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assignments p where p.id=assignment_topics.assignment_id))));
grant select on public.assignment_submissions to authenticated;
create policy read_assignment_submissions on public.assignment_submissions for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assignments p where p.id=assignment_submissions.assignment_id))));
grant insert, update on public.assignment_submissions to authenticated;
create policy insert_assignment_submissions on public.assignment_submissions for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assignments p where p.id=assignment_submissions.assignment_id))));
create policy update_assignment_submissions on public.assignment_submissions for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assignments p where p.id=assignment_submissions.assignment_id)))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assignments p where p.id=assignment_submissions.assignment_id))));
grant select on public.assessments to authenticated;
create policy read_assessments on public.assessments for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_teach(staff_assignment_id))));
grant insert, update on public.assessments to authenticated;
create policy insert_assessments on public.assessments for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_teach(staff_assignment_id))));
create policy update_assessments on public.assessments for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_teach(staff_assignment_id)))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (public.can_teach(staff_assignment_id))));
grant select on public.assessment_topics to authenticated;
create policy read_assessment_topics on public.assessment_topics for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessments p where p.id=assessment_topics.assessment_id))));
grant insert, update on public.assessment_topics to authenticated;
create policy insert_assessment_topics on public.assessment_topics for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessments p where p.id=assessment_topics.assessment_id))));
create policy update_assessment_topics on public.assessment_topics for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessments p where p.id=assessment_topics.assessment_id)))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessments p where p.id=assessment_topics.assessment_id))));
grant select on public.assessment_questions to authenticated;
create policy read_assessment_questions on public.assessment_questions for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessments p where p.id=assessment_questions.assessment_id))));
grant insert, update on public.assessment_questions to authenticated;
create policy insert_assessment_questions on public.assessment_questions for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessments p where p.id=assessment_questions.assessment_id))));
create policy update_assessment_questions on public.assessment_questions for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessments p where p.id=assessment_questions.assessment_id)))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessments p where p.id=assessment_questions.assessment_id))));
grant select on public.assessment_scores to authenticated;
create policy read_assessment_scores on public.assessment_scores for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessments p where p.id=assessment_scores.assessment_id))));
grant insert, update on public.assessment_scores to authenticated;
create policy insert_assessment_scores on public.assessment_scores for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessments p where p.id=assessment_scores.assessment_id))));
create policy update_assessment_scores on public.assessment_scores for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessments p where p.id=assessment_scores.assessment_id)))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessments p where p.id=assessment_scores.assessment_id))));
grant select on public.assessment_question_scores to authenticated;
create policy read_assessment_question_scores on public.assessment_question_scores for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessment_scores p where p.id=assessment_question_scores.score_id))));
grant insert, update on public.assessment_question_scores to authenticated;
create policy insert_assessment_question_scores on public.assessment_question_scores for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessment_scores p where p.id=assessment_question_scores.score_id))));
create policy update_assessment_question_scores on public.assessment_question_scores for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessment_scores p where p.id=assessment_question_scores.score_id)))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (exists(select 1 from public.assessment_scores p where p.id=assessment_question_scores.score_id))));
grant select on public.generated_reports to authenticated;
create policy read_generated_reports on public.generated_reports for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant insert, update on public.generated_reports to authenticated;
create policy insert_generated_reports on public.generated_reports for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_generated_reports on public.generated_reports for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.report_templates to authenticated;
create policy read_report_templates on public.report_templates for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant insert, update on public.report_templates to authenticated;
create policy insert_report_templates on public.report_templates for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_report_templates on public.report_templates for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.report_access_logs to authenticated;
create policy read_report_access_logs on public.report_access_logs for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant insert, update on public.report_access_logs to authenticated;
create policy insert_report_access_logs on public.report_access_logs for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_report_access_logs on public.report_access_logs for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.ai_conversations to authenticated;
create policy read_ai_conversations on public.ai_conversations for select to authenticated using (institution_id=(select public.actor_institution()) and (user_id=(select auth.uid())));
grant select on public.ai_messages to authenticated;
create policy read_ai_messages on public.ai_messages for select to authenticated using (institution_id=(select public.actor_institution()) and (exists(select 1 from public.ai_conversations c where c.id=ai_messages.conversation_id)));
grant select on public.ai_agent_runs to authenticated;
create policy read_ai_agent_runs on public.ai_agent_runs for select to authenticated using (institution_id=(select public.actor_institution()) and (user_id=(select auth.uid())));
grant select on public.ai_tool_execution_logs to authenticated;
create policy read_ai_tool_execution_logs on public.ai_tool_execution_logs for select to authenticated using (institution_id=(select public.actor_institution()) and (exists(select 1 from public.ai_agent_runs r where r.id=ai_tool_execution_logs.run_id)));
grant select on public.ai_analysis_results to authenticated;
create policy read_ai_analysis_results on public.ai_analysis_results for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.ai_analysis_evidence to authenticated;
create policy read_ai_analysis_evidence on public.ai_analysis_evidence for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.academic_interventions to authenticated;
create policy read_academic_interventions on public.academic_interventions for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant insert, update on public.academic_interventions to authenticated;
create policy insert_academic_interventions on public.academic_interventions for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_academic_interventions on public.academic_interventions for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.intervention_followups to authenticated;
create policy read_intervention_followups on public.intervention_followups for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant insert, update on public.intervention_followups to authenticated;
create policy insert_intervention_followups on public.intervention_followups for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_intervention_followups on public.intervention_followups for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.academic_thresholds to authenticated;
create policy read_academic_thresholds on public.academic_thresholds for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant insert, update on public.academic_thresholds to authenticated;
create policy insert_academic_thresholds on public.academic_thresholds for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_academic_thresholds on public.academic_thresholds for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.ai_usage_logs to authenticated;
create policy read_ai_usage_logs on public.ai_usage_logs for select to authenticated using (institution_id=(select public.actor_institution()) and (user_id=(select auth.uid())));
grant select on public.communication_campaigns to authenticated;
create policy read_communication_campaigns on public.communication_campaigns for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.communication_recipients to authenticated;
create policy read_communication_recipients on public.communication_recipients for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.communication_drafts to authenticated;
create policy read_communication_drafts on public.communication_drafts for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.communication_approvals to authenticated;
create policy read_communication_approvals on public.communication_approvals for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.communication_templates to authenticated;
create policy read_communication_templates on public.communication_templates for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant insert, update on public.communication_templates to authenticated;
create policy insert_communication_templates on public.communication_templates for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_communication_templates on public.communication_templates for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.communication_delivery_logs to authenticated;
create policy read_communication_delivery_logs on public.communication_delivery_logs for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.notification_schedules to authenticated;
create policy read_notification_schedules on public.notification_schedules for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.notification_preferences to authenticated;
create policy read_notification_preferences on public.notification_preferences for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (user_id=(select auth.uid()))));
grant select on public.notifications to authenticated;
create policy read_notifications on public.notifications for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or (staff_id is null or staff_id=(select public.actor_staff()))));
grant insert, update on public.notifications to authenticated;
create policy insert_notifications on public.notifications for insert to authenticated with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
create policy update_notifications on public.notifications for update to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()))) with check (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.audit_logs to authenticated;
create policy read_audit_logs on public.audit_logs for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));
grant select on public.system_activity_logs to authenticated;
create policy read_system_activity_logs on public.system_activity_logs for select to authenticated using (institution_id=(select public.actor_institution()) and ((select public.actor_admin())));

-- Service-role access is reserved for server-side account provisioning, AI and delivery.
grant all on all tables in schema public to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('academic-files','academic-files',false,10485760,array['application/pdf','image/png','image/jpeg','image/webp']),
       ('academic-reports','academic-reports',false,15728640,array['application/pdf'])
on conflict(id) do nothing;
create policy admin_academic_storage_read on storage.objects for select to authenticated using (
  bucket_id in ('academic-files','academic-reports') and (storage.foldername(name))[1]=(select public.actor_institution())::text and (select public.actor_admin()));
create policy admin_academic_storage_insert on storage.objects for insert to authenticated with check (
  bucket_id in ('academic-files','academic-reports') and (storage.foldername(name))[1]=(select public.actor_institution())::text and (select public.actor_admin()));
create policy admin_academic_storage_delete on storage.objects for delete to authenticated using (
  bucket_id in ('academic-files','academic-reports') and (storage.foldername(name))[1]=(select public.actor_institution())::text and (select public.actor_admin()));

create function public.write_audit() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.audit_logs(institution_id,actor_id,table_name,action,record_id,changes)
  values(new.institution_id,auth.uid(),tg_table_name,lower(tg_op),new.id,
    case when tg_op='UPDATE' then jsonb_build_object('previous_status',to_jsonb(old)->'status','status',to_jsonb(new)->'status') else null end);
  return new;
end $$;
revoke all on function public.write_audit() from public;
do $$
declare t text;
begin
  foreach t in array array['students','staff','student_enrollments','staff_assignments','class_sessions','attendance_records','topic_progress','assignments','assignment_submissions',
     'assessments','assessment_scores','calendar_events','timetable_entries','institution_settings','academic_interventions','communication_campaigns','generated_reports','profiles','user_roles']
  loop
    execute format('create trigger audit_row after insert or update on public.%I for each row execute function public.write_audit()',t);
  end loop;
end $$;
commit;

-- =============================================================================
-- Migration: 202611270003_academic_workflows.sql
-- =============================================================================
begin;
create function public.sync_enrollment() returns trigger language plpgsql security definer set search_path='' as $$
declare d date; original date;
begin
  if tg_op='INSERT' or new.batch_id is distinct from old.batch_id or new.active is distinct from old.active then
    select (now() at time zone coalesce(s.timezone,'Asia/Kolkata'))::date into d
      from public.institutions i left join public.institution_settings s on i.id=s.institution_id where i.id=new.institution_id;
    if tg_op='INSERT' then d:=coalesce(new.admission_date,d); end if;
    select starts_on into original from public.student_enrollments where student_id=new.id and ends_on is null;
    if original is not null then
       if original>=d and new.active then
          update public.student_enrollments set batch_id=new.batch_id where student_id=new.id and ends_on is null;
          return new;
       end if;
       update public.student_enrollments set ends_on=greatest(starts_on,d-1) where student_id=new.id and ends_on is null;
    end if;
    if new.active then insert into public.student_enrollments(institution_id,student_id,batch_id,starts_on)
       values(new.institution_id,new.id,new.batch_id,d); end if;
  end if;
  return new;
end $$;
create trigger student_enrollment after insert or update on public.students for each row execute function public.sync_enrollment();

create function public.validate_timezone() returns trigger language plpgsql set search_path='' as $$
begin
  if (new.opens_at is null)<>(new.closes_at is null) or new.opens_at>=new.closes_at then
    raise exception 'Specify both working hours, with closing time after opening time';
  end if;
  if cardinality(new.working_days) not between 1 and 7 or not new.working_days<@array[1,2,3,4,5,6,7]::smallint[] then
    raise exception 'Specify valid working days';
  end if;
  if not exists(select 1 from pg_catalog.pg_timezone_names where name=new.timezone) then
    raise exception 'Choose a valid IANA time zone';
  end if;
  return new;
end $$;
create trigger settings_timezone before insert or update on public.institution_settings for each row execute function public.validate_timezone();

create function public.validate_schedule() returns trigger language plpgsql security definer set search_path='' as $$
declare a public.staff_assignments; rules public.institution_settings; local_start timestamp; local_end timestamp;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.institution_id::text,0));
  if tg_table_name='calendar_events' then
    if new.event_type='holiday' and exists(
      select 1 from public.timetable_entries e join public.staff_assignments t on t.id=e.staff_assignment_id
      where e.institution_id=new.institution_id and e.status<>'cancelled' and (new.batch_id is null or t.batch_id=new.batch_id)
        and e.starts_at<new.ends_at and e.ends_at>new.starts_at) then
      raise exception 'Cancel or reschedule overlapping classes before creating this holiday';
    end if;
    return new;
  end if;
  if tg_op='UPDATE' and (old.staff_assignment_id,old.starts_at,old.ends_at,old.status) is distinct from (new.staff_assignment_id,new.starts_at,new.ends_at,new.status) then
    if exists(select 1 from public.class_sessions c where c.timetable_id=old.id) then
      raise exception 'A timetable entry with a saved session cannot be changed';
    end if;
    insert into public.timetable_history(institution_id,timetable_id,previous_start,previous_end,status,actor_id)
      values(old.institution_id,old.id,old.starts_at,old.ends_at,old.status,auth.uid());
    if new.status<>'cancelled' and (old.starts_at,old.ends_at) is distinct from (new.starts_at,new.ends_at) then new.status:='rescheduled'; end if;
  end if;
  if new.status='cancelled' then return new; end if;
  select * into a from public.staff_assignments where id=new.staff_assignment_id;
  if not coalesce(a.active,false) then raise exception 'Select an active teaching assignment'; end if;
  select * into rules from public.institution_settings where institution_id=new.institution_id;
  if rules.opens_at is not null and rules.closes_at is not null then
    local_start:=new.starts_at at time zone rules.timezone;
    local_end:=new.ends_at at time zone rules.timezone;
    if local_start::date<>local_end::date or local_start::time<rules.opens_at or local_end::time>rules.closes_at or
       not (extract(isodow from local_start)::smallint=any(rules.working_days)) then
       raise exception 'The class falls outside the configured institutional hours';
    end if;
  end if;
  if exists(select 1 from public.timetable_entries e join public.staff_assignments t on t.id=e.staff_assignment_id
      where e.institution_id=new.institution_id and e.id<>new.id and e.status<>'cancelled'
         and (t.batch_id=a.batch_id or t.staff_id=a.staff_id) and e.starts_at<new.ends_at and e.ends_at>new.starts_at) then
    raise exception 'The staff member or batch already has a class during this period';
  end if;
  if exists(select 1 from public.calendar_events e where e.institution_id=new.institution_id and e.event_type='holiday'
      and (e.batch_id is null or e.batch_id=a.batch_id) and e.starts_at<new.ends_at and e.ends_at>new.starts_at) then
    raise exception 'A holiday overlaps this session';
  end if;
  return new;
end $$;
create trigger timetable_conflicts before insert or update on public.timetable_entries for each row execute function public.validate_schedule();
create trigger calendar_conflicts before insert or update on public.calendar_events for each row execute function public.validate_schedule();

create function public.schedule_recurrence(p_value jsonb,p_weeks int) returns setof public.timetable_entries
language plpgsql security invoker set search_path='' as $$
declare n int; series uuid:=gen_random_uuid(); zone text; starts timestamptz; ends timestamptz;
begin
  if not public.actor_admin() or p_weeks not between 2 and 52 then raise exception 'Invalid recurring schedule'; end if;
  select timezone into zone from public.institution_settings limit 1;
  zone:=coalesce(zone,'Asia/Kolkata');
  starts:=(p_value->>'starts_at')::timestamptz; ends:=(p_value->>'ends_at')::timestamptz;
  for n in 0..p_weeks-1 loop
    return query insert into public.timetable_entries(institution_id,staff_assignment_id,title,starts_at,ends_at,recurrence_id)
      values(public.actor_institution(),(p_value->>'staff_assignment_id')::uuid,p_value->>'title',
        ((starts at time zone zone)+n*interval '7 days') at time zone zone,
        ((ends at time zone zone)+n*interval '7 days') at time zone zone,series) returning *;
  end loop;
end $$;
revoke all on function public.schedule_recurrence(jsonb,int) from public,anon;
grant execute on function public.schedule_recurrence(jsonb,int) to authenticated;

create function public.teachable_topic(a uuid,t uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.staff_assignments l join public.batches b on b.id=l.batch_id
    join public.syllabi s on s.class_id=b.class_id and s.academic_year_id=b.academic_year_id and s.subject_id=l.subject_id
    join public.chapters c on c.syllabus_id=s.id join public.topics p on p.chapter_id=c.id
    where l.id=a and p.id=t)
$$;
revoke all on function public.teachable_topic(uuid,uuid) from public,anon,authenticated;

create function public.topic_progress_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not public.teachable_topic(new.staff_assignment_id,new.topic_id) or
    (new.subtopic_id is not null and not exists(select 1 from public.subtopics where id=new.subtopic_id and topic_id=new.topic_id)) then
    raise exception 'This topic is outside the selected teaching assignment';
  end if;
  if new.completion>0 then new.actual_starts_on:=coalesce(new.actual_starts_on,current_date); end if;
  if new.completion=100 then
    new.completed_on:=coalesce(new.completed_on,current_date);
    if new.status<>'revision_required' then new.status:='completed'; end if;
  else
    new.completed_on:=null;
    if new.status='completed' then raise exception 'A completed topic must have 100%% progress'; end if;
  end if;
  return new;
end $$;
create trigger progress_guard before insert or update on public.topic_progress for each row execute function public.topic_progress_guard();
create function public.record_progress() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' or (old.completion,old.status) is distinct from (new.completion,new.status) then
    insert into public.syllabus_progress_history(institution_id,progress_id,completion,status,actor_id)
    values(new.institution_id,new.id,new.completion,new.status,auth.uid());
  end if;
  return new;
end $$;
create trigger progress_history after insert or update on public.topic_progress for each row execute function public.record_progress();

create function public.record_class_session(p_session jsonb,p_topics uuid[],p_subtopics uuid[],p_roster jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  sid uuid; a public.staff_assignments; existing public.class_sessions; scheduled public.timetable_entries;
  inst uuid:=public.actor_institution(); topic uuid; subtopic uuid; parent uuid; roster jsonb; eligible int;
  day date:=(p_session->>'date')::date; request uuid:=(p_session->>'request_id')::uuid;
  scheduled_id uuid:=(p_session->>'timetable_id')::uuid; staff_assignment uuid:=(p_session->>'staff_assignment_id')::uuid;
  state text:=p_session->>'status'; is_revision boolean:=coalesce((p_session->>'revision')::boolean,false);
  started_at timestamptz:=(p_session->>'actual_start')::timestamptz; ended_at timestamptz:=(p_session->>'actual_end')::timestamptz;
begin
  if inst is null or not public.actor_permission('record_sessions') or not public.can_teach(staff_assignment) or state is null or state not in ('draft','completed') or request is null then
    raise exception 'This teaching assignment is unavailable';
  end if;
  if jsonb_typeof(p_roster) is distinct from 'array' or jsonb_array_length(p_roster)>2000 or cardinality(p_topics)>500 or cardinality(p_subtopics)>500 then
    raise exception 'Invalid roster or topic list';
  end if;
  select * into a from public.staff_assignments where id=staff_assignment;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(scheduled_id,request)::text,13));
  if scheduled_id is not null then
    select * into scheduled from public.timetable_entries where id=scheduled_id for update;
    if scheduled.id is null or scheduled.staff_assignment_id<>a.id or scheduled.status='cancelled' or
      day<>(scheduled.starts_at at time zone coalesce((select timezone from public.institution_settings where institution_id=inst),'Asia/Kolkata'))::date then
      raise exception 'The timetable entry is unavailable';
    end if;
  end if;
  select * into existing from public.class_sessions
    where request_id=request or (scheduled_id is not null and timetable_id=scheduled_id) for update;
  if existing.id is not null and (existing.institution_id<>inst or existing.staff_assignment_id<>a.id or
    (existing.status='completed' and (state<>'completed' or existing.date<>day or existing.request_id<>request))) then
    raise exception 'The session has already been submitted or has a different assignment';
  end if;
  if existing.id is null then
    insert into public.class_sessions(institution_id,staff_assignment_id,timetable_id,date,duration_minutes,status,notes,revision,request_id,actual_start,actual_end)
    values(inst,a.id,scheduled_id,day,(p_session->>'duration_minutes')::int,state,p_session->>'notes',is_revision,request,started_at,ended_at) returning id into sid;
  else
    sid:=existing.id;
    update public.class_sessions set duration_minutes=(p_session->>'duration_minutes')::int,status=state,date=day,
      notes=p_session->>'notes',revision=is_revision,actual_start=started_at,
      actual_end=ended_at where id=sid;
  end if;
  if state='completed' then
    select count(distinct student_id) into eligible from public.student_enrollments e
      where e.batch_id=a.batch_id and e.starts_on<=day and (e.ends_on is null or e.ends_on>=day);
    if eligible<>jsonb_array_length(p_roster) or eligible<>(select count(distinct value->>'student_id') from jsonb_array_elements(p_roster)) then
      raise exception 'Record an attendance status for every eligible student';
    end if;
  end if;
  delete from public.session_topics where session_id=sid;
  delete from public.session_subtopics where session_id=sid;
  foreach topic in array coalesce(p_topics,array[]::uuid[]) loop
    if not public.teachable_topic(a.id,topic) then raise exception 'A selected topic is outside this assignment'; end if;
    insert into public.session_topics(institution_id,session_id,topic_id,revision) values(inst,sid,topic,is_revision) on conflict do nothing;
    if state='completed' and not is_revision then
      insert into public.topic_progress(institution_id,staff_assignment_id,topic_id,completion,status,actual_starts_on,completed_on)
        values(inst,a.id,topic,100,'completed',day,day)
        on conflict(staff_assignment_id,topic_id,subtopic_id) do update set completion=100,status='completed',
          completed_on=coalesce(public.topic_progress.completed_on,excluded.completed_on);
    end if;
  end loop;
  foreach subtopic in array coalesce(p_subtopics,array[]::uuid[]) loop
    select topic_id into parent from public.subtopics where id=subtopic;
    if parent is null or not public.teachable_topic(a.id,parent) then raise exception 'A selected subtopic is outside this assignment'; end if;
    insert into public.session_subtopics(institution_id,session_id,subtopic_id,revision) values(inst,sid,subtopic,is_revision) on conflict do nothing;
    if state='completed' and not is_revision then
      insert into public.topic_progress(institution_id,staff_assignment_id,topic_id,subtopic_id,completion,status,actual_starts_on,completed_on)
        values(inst,a.id,parent,subtopic,100,'completed',day,day)
        on conflict(staff_assignment_id,topic_id,subtopic_id) do update set completion=100,status='completed',
          completed_on=coalesce(public.topic_progress.completed_on,excluded.completed_on);
    end if;
  end loop;
  if state='draft' then delete from public.attendance_records where session_id=sid; delete from public.student_observations where session_id=sid; end if;
  for roster in select value from jsonb_array_elements(p_roster) loop
    if not exists(select 1 from public.student_enrollments e where e.student_id=(roster->>'student_id')::uuid and e.batch_id=a.batch_id
      and e.starts_on<=day and (e.ends_on is null or e.ends_on>=day)) then raise exception 'A student was outside the session roster'; end if;
    if roster->>'status' is not null then
      insert into public.attendance_records(institution_id,session_id,student_id,status,remarks)
      values(inst,sid,(roster->>'student_id')::uuid,roster->>'status',roster->>'remarks')
      on conflict(session_id,student_id) do update set status=excluded.status,remarks=excluded.remarks
      where (public.attendance_records.status,public.attendance_records.remarks) is distinct from (excluded.status,excluded.remarks);
    elsif state='completed' then raise exception 'Every student needs an attendance status'; end if;
    insert into public.student_observations(institution_id,session_id,student_id,attentiveness,participation,understanding,completed_classwork,needs_support,follow_up,remarks)
      values(inst,sid,(roster->>'student_id')::uuid,roster->>'attentiveness',roster->>'participation',roster->>'understanding',
         (roster->>'completed_classwork')::boolean,(roster->>'needs_support')::boolean,(roster->>'follow_up')::boolean,roster->>'observation')
      on conflict(session_id,student_id) do update set attentiveness=excluded.attentiveness,participation=excluded.participation,understanding=excluded.understanding,
        completed_classwork=excluded.completed_classwork,needs_support=excluded.needs_support,follow_up=excluded.follow_up,remarks=excluded.remarks;
  end loop;
  return sid;
end $$;
revoke all on function public.record_class_session(jsonb,uuid[],uuid[],jsonb) from public,anon;
grant execute on function public.record_class_session(jsonb,uuid[],uuid[],jsonb) to authenticated;

create function public.validate_score() returns trigger language plpgsql security definer set search_path='' as $$
declare batch uuid; max_score numeric; day date;
begin
  if tg_table_name='assessment_scores' then
    select a.batch_id,t.max_marks,t.assessment_on into batch,max_score,day from public.assessments t join public.staff_assignments a on a.id=t.staff_assignment_id
      where t.id=new.assessment_id for share of t;
    if tg_op='UPDATE' and not old.draft and new.draft then raise exception 'Finalized scores cannot be returned to draft'; end if;
  else
    select a.batch_id,t.max_marks,t.assigned_on into batch,max_score,day from public.assignments t join public.staff_assignments a on a.id=t.staff_assignment_id
      where t.id=new.assignment_id for share of t;
  end if;
  if not exists(select 1 from public.student_enrollments e where e.student_id=new.student_id and e.batch_id=batch
      and e.starts_on<=day and (e.ends_on is null or e.ends_on>=day)) then raise exception 'This student was outside the eligible roster'; end if;
  if new.marks is not null and (max_score is null or new.marks>max_score) then raise exception 'Marks must be within the configured maximum'; end if;
  return new;
end $$;
create trigger score_guard before insert or update on public.assessment_scores for each row execute function public.validate_score();
create trigger submission_guard before insert or update on public.assignment_submissions for each row execute function public.validate_score();

create function public.guard_academic_work() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_table_name='assessments' and exists(select 1 from public.assessment_scores where assessment_id=old.id
    and (marks>new.max_marks or old.staff_assignment_id<>new.staff_assignment_id or old.assessment_on<>new.assessment_on)) then
    raise exception 'Existing scores require the original roster, date, and a sufficient mark maximum';
  end if;
  if tg_table_name='assignments' and exists(select 1 from public.assignment_submissions where assignment_id=old.id
    and ((marks is not null and (new.max_marks is null or marks>new.max_marks))
    or old.staff_assignment_id<>new.staff_assignment_id or old.assigned_on<>new.assigned_on)) then
    raise exception 'Existing submissions require the original roster, date, and a sufficient mark maximum';
  end if;
  return new;
end $$;
create trigger assessment_integrity before update on public.assessments for each row execute function public.guard_academic_work();
create trigger assignment_integrity before update on public.assignments for each row execute function public.guard_academic_work();

-- Only expose notifications to Realtime clients that pass the regular SELECT policy.
do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
revoke all on function public.sync_enrollment(),public.validate_timezone(),public.validate_schedule(),public.topic_progress_guard(),
  public.record_progress(),public.validate_score(),public.guard_academic_work() from public,anon,authenticated;
commit;

-- =============================================================================
-- Migration: 202611270004_accounts.sql
-- =============================================================================
begin;
create function public.link_invited_staff(p_institution uuid,p_staff uuid,p_user uuid,p_name text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare result uuid;
begin
  insert into public.profiles(institution_id,staff_id,user_id,display_name) values(p_institution,p_staff,p_user,p_name)
    returning id into result;
  insert into public.user_roles(institution_id,profile_id,role) values(p_institution,result,'staff');
  return result;
end $$;
revoke all on function public.link_invited_staff(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.link_invited_staff(uuid,uuid,uuid,text) to service_role;
create unique index unique_staff_account on public.profiles(staff_id) where staff_id is not null;
commit;

-- =============================================================================
-- Migration: 202611270005_delivery.sql
-- =============================================================================
begin;
alter table public.students add column guardian_contact_verified boolean not null default false;
alter table public.communication_delivery_logs add column created_by_approval uuid;
create index pending_delivery_work on public.communication_delivery_logs(status,created_at) where status in ('queued','sending');
create index unapplied_provider_events on public.provider_webhook_events(provider,provider_id) where applied_at is null;
create unique index one_result_per_ai_run on public.ai_analysis_results(run_id);

-- Keep service checkpoints out of PostgREST exposes. Application credentials must not be used in browser code.
create schema if not exists scm_agent;
revoke all on schema scm_agent from public,anon,authenticated;
commit;

-- =============================================================================
-- Migration: 202611270006_permissions_and_profiles.sql
-- =============================================================================
begin;

create function public.actor_permission(capability text) returns boolean
language sql stable security definer set search_path='' as $$
  select public.actor_admin() or (public.actor_staff() is not null and coalesce((
    select enabled from public.role_permissions where institution_id=public.actor_institution()
    and role='staff' and permission=capability),true))
$$;
revoke all on function public.actor_permission(text) from public,anon;
grant execute on function public.actor_permission(text) to authenticated;

drop policy read_role_permissions on public.role_permissions;
create policy read_role_permissions on public.role_permissions for select to authenticated
  using (institution_id=(select public.actor_institution()) and ((select public.actor_admin()) or role='staff'));

create policy restrict_staff_insert on public.topic_progress as restrictive for insert to authenticated
  with check (public.actor_permission('syllabus'));
create policy restrict_staff_update on public.topic_progress as restrictive for update to authenticated
  using (public.actor_permission('syllabus')) with check (public.actor_permission('syllabus'));

create policy restrict_staff_insert on public.assignments as restrictive for insert to authenticated
  with check (public.actor_permission('assignments'));
create policy restrict_staff_update on public.assignments as restrictive for update to authenticated
  using (public.actor_permission('assignments')) with check (public.actor_permission('assignments'));

create policy restrict_staff_insert on public.assignment_submissions as restrictive for insert to authenticated
  with check (public.actor_permission('assignments'));
create policy restrict_staff_update on public.assignment_submissions as restrictive for update to authenticated
  using (public.actor_permission('assignments')) with check (public.actor_permission('assignments'));

create policy restrict_staff_insert on public.assignment_topics as restrictive for insert to authenticated
  with check (public.actor_permission('assignments'));
create policy restrict_staff_update on public.assignment_topics as restrictive for update to authenticated
  using (public.actor_permission('assignments')) with check (public.actor_permission('assignments'));

create policy restrict_staff_insert on public.assessments as restrictive for insert to authenticated
  with check (public.actor_permission('assessments'));
create policy restrict_staff_update on public.assessments as restrictive for update to authenticated
  using (public.actor_permission('assessments')) with check (public.actor_permission('assessments'));

create policy restrict_staff_insert on public.assessment_scores as restrictive for insert to authenticated
  with check (public.actor_permission('assessments'));
create policy restrict_staff_update on public.assessment_scores as restrictive for update to authenticated
  using (public.actor_permission('assessments')) with check (public.actor_permission('assessments'));

create policy restrict_staff_insert on public.assessment_topics as restrictive for insert to authenticated
  with check (public.actor_permission('assessments'));
create policy restrict_staff_update on public.assessment_topics as restrictive for update to authenticated
  using (public.actor_permission('assessments')) with check (public.actor_permission('assessments'));

create policy restrict_staff_insert on public.assessment_questions as restrictive for insert to authenticated
  with check (public.actor_permission('assessments'));
create policy restrict_staff_update on public.assessment_questions as restrictive for update to authenticated
  using (public.actor_permission('assessments')) with check (public.actor_permission('assessments'));

create policy restrict_staff_insert on public.assessment_question_scores as restrictive for insert to authenticated
  with check (public.actor_permission('assessments'));
create policy restrict_staff_update on public.assessment_question_scores as restrictive for update to authenticated
  using (public.actor_permission('assessments')) with check (public.actor_permission('assessments'));


-- Visible rosters contain academic identity only. Administrators use explicit privileged profile operations.
revoke select,insert,update on public.students from authenticated;
grant select(id,institution_id,name,admission_number,batch_id,academic_status,active,created_at) on public.students to authenticated;
create function public.read_student_profiles(p_offset int default 0,p_limit int default 500,p_id uuid default null)
returns setof public.students language plpgsql stable security definer set search_path='' as $$
begin
  if not public.actor_admin() then raise exception 'Administrator access is required' using errcode='42501'; end if;
  return query select s.* from public.students s where s.institution_id=public.actor_institution() and (p_id is null or s.id=p_id)
    order by s.created_at desc,s.id offset greatest(p_offset,0) limit least(greatest(p_limit,1),500);
end $$;
revoke all on function public.read_student_profiles(int,int,uuid) from public,anon;
grant execute on function public.read_student_profiles(int,int,uuid) to authenticated;

create function public.save_student_profile(p_id uuid,p_value jsonb,p_create boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  form public.students;
  saved uuid;
  site uuid:=public.actor_institution();
begin
  if not public.actor_admin() then raise exception 'Administrator access is required' using errcode='42501'; end if;
  form:=jsonb_populate_record(null::public.students,p_value);
  if char_length(trim(form.name)) not between 1 and 250 or char_length(trim(form.admission_number)) not between 1 and 250 then
    raise exception 'Enter a student name and admission number';
  end if;
  if p_create then
    insert into public.students(id,institution_id,batch_id,name,admission_number,birth_date,gender,admission_date,
      guardian_name,guardian_phone,guardian_email,guardian_contact_verified,guardian_email_consent,guardian_whatsapp_consent,
      emergency_contact,address,academic_status,active)
    values(p_id,site,form.batch_id,trim(form.name),trim(form.admission_number),form.birth_date,form.gender,form.admission_date,
      form.guardian_name,form.guardian_phone,form.guardian_email,coalesce(form.guardian_contact_verified,false),
      coalesce(form.guardian_email_consent,false),coalesce(form.guardian_whatsapp_consent,false),form.emergency_contact,form.address,
      coalesce(form.academic_status,'enrolled'),coalesce(form.active,true))
    on conflict(id) do nothing returning id into saved;
    if saved is null then select id into saved from public.students where id=p_id and institution_id=site; end if;
  else
    update public.students set batch_id=form.batch_id,name=trim(form.name),admission_number=trim(form.admission_number),
      birth_date=form.birth_date,gender=form.gender,admission_date=form.admission_date,guardian_name=form.guardian_name,
      guardian_phone=form.guardian_phone,guardian_email=form.guardian_email,guardian_contact_verified=form.guardian_contact_verified,
      guardian_email_consent=form.guardian_email_consent,guardian_whatsapp_consent=form.guardian_whatsapp_consent,
      emergency_contact=form.emergency_contact,address=form.address,academic_status=form.academic_status,active=form.active
    where id=p_id and institution_id=site returning id into saved;
  end if;
  if saved is null then raise exception 'This student profile is unavailable' using errcode='42501'; end if;
  return saved;
end $$;
revoke all on function public.save_student_profile(uuid,jsonb,boolean) from public,anon;
grant execute on function public.save_student_profile(uuid,jsonb,boolean) to authenticated;

create function public.import_student_profiles(p_rows jsonb)
returns int language plpgsql security definer set search_path='' as $$
declare student jsonb;
begin
  if not public.actor_admin() then raise exception 'Administrator access is required' using errcode='42501'; end if;
  if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows) not between 1 and 300 then
    raise exception 'Import between 1 and 300 profiles';
  end if;
  for student in select value from jsonb_array_elements(p_rows) loop
    perform public.save_student_profile(gen_random_uuid(),student,true);
  end loop;
  return jsonb_array_length(p_rows);
end $$;
revoke all on function public.import_student_profiles(jsonb) from public,anon;
grant execute on function public.import_student_profiles(jsonb) to authenticated;

alter table public.report_templates add column report_type text;
alter table public.report_templates add column signature_label text;
alter table public.institution_settings add column logo_path text;

create function public.validate_intervention() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' or (new.student_id,new.staff_id) is distinct from (old.student_id,old.staff_id) then
    if not exists(select 1 from public.students s join public.staff_assignments a on a.batch_id=s.batch_id
      join public.staff t on t.id=a.staff_id where s.id=new.student_id and t.id=new.staff_id and t.active and a.active) then
      raise exception 'Assign an active teacher for the student’s batch';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.validate_intervention() from public,anon,authenticated;
create trigger intervention_assignment before insert or update on public.academic_interventions for each row execute function public.validate_intervention();

commit;

-- =============================================================================
-- Migration: 202611270007_files.sql
-- =============================================================================
begin;
create function public.record_file_path(p_type text,p_id uuid) returns text
language plpgsql stable security definer set search_path='' as $$
declare result text; site uuid:=public.actor_institution();
begin
  if site is null then return null; end if;
  case p_type
    when 'student' then
      if public.actor_admin() then select photo_path into result from public.students where institution_id=site and id=p_id; end if;
    when 'staff' then
      if public.actor_admin() or p_id=public.actor_staff() then select photo_path into result from public.staff where institution_id=site and id=p_id; end if;
    when 'assignment' then
      select attachment_path into result from public.assignments where institution_id=site and id=p_id and public.can_teach(staff_assignment_id);
    when 'institution' then
      if public.actor_admin() then select logo_path into result from public.institution_settings where institution_id=site and id=p_id; end if;
    else return null;
  end case;
  return result;
end $$;
revoke all on function public.record_file_path(text,uuid) from public,anon;
grant execute on function public.record_file_path(text,uuid) to authenticated;

create function public.can_upload_assignment(name text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare folders text[]:=storage.foldername(name);
begin
  if folders[1] is distinct from public.actor_institution()::text or folders[2] is distinct from 'assignment' or
    folders[3] is null or folders[3] !~ '^[a-fA-F0-9-]{36}$' or not public.actor_permission('assignments') then return false; end if;
  return exists(select 1 from public.assignments a where a.id=folders[3]::uuid and public.can_teach(a.staff_assignment_id));
exception when invalid_text_representation then return false;
end $$;
revoke all on function public.can_upload_assignment(text) from public,anon;
grant execute on function public.can_upload_assignment(text) to authenticated;
create policy staff_assignment_upload on storage.objects for insert to authenticated with check (
  bucket_id='academic-files' and public.can_upload_assignment(name));
create policy staff_assignment_files on storage.objects for select to authenticated using (
  bucket_id='academic-files' and (storage.foldername(name))[1]=(select public.actor_institution())::text
  and (storage.foldername(name))[2]='assignment' and exists (
    select 1 from public.assignments a where a.attachment_path=storage.objects.name and public.can_teach(a.staff_assignment_id)));
create policy staff_profile_photo on storage.objects for select to authenticated using (
  bucket_id='academic-files' and (storage.foldername(name))[1]=(select public.actor_institution())::text
  and (storage.foldername(name))[2]='staff' and exists (
    select 1 from public.staff s where s.id=(select public.actor_staff()) and s.photo_path=storage.objects.name));
create policy staff_unlinked_file_cleanup on storage.objects for delete to authenticated using (
  bucket_id='academic-files' and public.can_upload_assignment(name)
  and not exists(select 1 from public.assignments a where a.attachment_path=storage.objects.name));

create function public.set_record_file(p_type text,p_id uuid,p_path text) returns boolean
language plpgsql security definer set search_path='' as $$
declare site uuid:=public.actor_institution(); saved uuid;
begin
  if site is null or p_path not like site::text||'/'||p_type||'/'||p_id::text||'/%' then return false; end if;
  if not exists(select 1 from storage.objects where bucket_id='academic-files' and name=p_path) then return false; end if;
  if p_type='assignment' and public.actor_permission('assignments') then
    update public.assignments set attachment_path=p_path where id=p_id and institution_id=site and public.can_teach(staff_assignment_id) returning id into saved;
  elsif public.actor_admin() then
    case p_type
      when 'student' then update public.students set photo_path=p_path where id=p_id and institution_id=site returning id into saved;
      when 'staff' then update public.staff set photo_path=p_path where id=p_id and institution_id=site returning id into saved;
      when 'institution' then update public.institution_settings set logo_path=p_path where id=p_id and institution_id=site returning id into saved;
      else return false;
    end case;
  end if;
  return saved is not null;
end $$;
revoke all on function public.set_record_file(text,uuid,text) from public,anon;
grant execute on function public.set_record_file(text,uuid,text) to authenticated;
commit;

-- =============================================================================
-- Migration: 202611270008_file_scope.sql
-- =============================================================================
begin;
alter table public.assignments add constraint assignment_attachment_path check (
  attachment_path is null or attachment_path like institution_id::text||'/assignment/'||id::text||'/%');
alter table public.staff add constraint staff_photo_path check (
  photo_path is null or photo_path like institution_id::text||'/staff/'||id::text||'/%');
alter table public.students add constraint student_photo_path check (
  photo_path is null or photo_path like institution_id::text||'/student/'||id::text||'/%');
alter table public.institution_settings add constraint institution_logo_scope check (
  logo_path is null or logo_path like institution_id::text||'/institution/'||id::text||'/%');
commit;

-- =============================================================================
-- Migration: 202611270009_api_limits.sql
-- =============================================================================
begin;
create table public.api_rate_limits(
  user_id uuid not null references auth.users(id) on delete cascade,
  route text not null,
  window_start timestamptz not null,
  requests integer not null,
  primary key(user_id,route,window_start)
);
create index api_rate_limits_retention on public.api_rate_limits(window_start);
alter table public.api_rate_limits enable row level security;
revoke all on public.api_rate_limits from public,anon,authenticated;
create function public.consume_api_quota(p_route text) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  slot timestamptz:=date_trunc('minute',clock_timestamp());
  cap int:=case p_route when 'academic' then 45 when 'files' then 10 when 'reports' then 8 when 'agent_write' then 30 when 'provider_check' then 4 end;
  count int;
begin
  if actor is null or cap is null or public.actor_institution() is null then return false; end if;
  if random()<0.02 then delete from public.api_rate_limits where window_start<slot-interval '1 day'; end if;
  insert into public.api_rate_limits(user_id,route,window_start,requests)
    values(actor,p_route,slot,1) on conflict(user_id,route,window_start) do update
    set requests=public.api_rate_limits.requests+1 where public.api_rate_limits.requests<cap returning requests into count;
  return count is not null;
end $$;
revoke all on function public.consume_api_quota(text) from public,anon;
grant execute on function public.consume_api_quota(text) to authenticated;
commit;

-- =============================================================================
-- Migration: 202611270010_work_topics.sql
-- =============================================================================
begin;
create function public.validate_work_topic() returns trigger language plpgsql security definer set search_path='' as $$
declare allocation uuid; maximum numeric;
begin
  if tg_table_name='assignment_topics' then
    select staff_assignment_id,max_marks into allocation,maximum from public.assignments where id=new.assignment_id;
  else
    select staff_assignment_id,max_marks into allocation,maximum from public.assessments where id=new.assessment_id;
  end if;
  if new.topic_id is not null and not public.teachable_topic(allocation,new.topic_id) then
    raise exception 'A selected topic is outside the teaching assignment';
  end if;
  if tg_table_name='assessment_questions' then
    if new.max_marks>maximum then raise exception 'Question marks exceed the assessment maximum'; end if;
    if tg_op='UPDATE' and exists(select 1 from public.assessment_question_scores q where q.question_id=old.id) and
       (new.assessment_id,new.topic_id,new.max_marks) is distinct from (old.assessment_id,old.topic_id,old.max_marks) then
      raise exception 'A question with scores keeps its topic and maximum marks';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.validate_work_topic() from public,anon,authenticated;
create trigger assignment_topic_scope before insert or update on public.assignment_topics for each row execute function public.validate_work_topic();
create trigger assessment_topic_scope before insert or update on public.assessment_topics for each row execute function public.validate_work_topic();
create trigger question_topic_scope before insert or update on public.assessment_questions for each row execute function public.validate_work_topic();

create function public.validate_question_score() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.assessment_scores s join public.assessment_questions q on q.assessment_id=s.assessment_id
      where s.id=new.score_id and q.id=new.question_id and s.status='evaluated' and new.marks<=q.max_marks) then
    raise exception 'Check the selected question and its mark maximum';
  end if;
  return new;
end $$;
revoke all on function public.validate_question_score() from public,anon,authenticated;
create trigger question_score_scope before insert or update on public.assessment_question_scores for each row execute function public.validate_question_score();

create function public.save_work_topics(p_kind text,p_parent uuid,p_topics uuid[],p_questions jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare site uuid:=public.actor_institution(); allocation uuid; topic uuid; maximum numeric; question jsonb;
begin
  if p_kind='assignments' then
    select staff_assignment_id into allocation from public.assignments where institution_id=site and id=p_parent for update;
  elsif p_kind='assessments' then
    select staff_assignment_id,max_marks into allocation,maximum from public.assessments where institution_id=site and id=p_parent for update;
  else return false;
  end if;
  if allocation is null or not public.can_teach(allocation) or not public.actor_permission(p_kind) then
    raise exception 'This academic record is unavailable' using errcode='42501';
  end if;
  if coalesce(cardinality(p_topics),0)>250 or jsonb_typeof(p_questions)<>'array' or jsonb_array_length(p_questions)>60 then
    raise exception 'The topic or question list is invalid';
  end if;
  if p_kind='assignments' then
    delete from public.assignment_topics where assignment_id=p_parent;
    foreach topic in array p_topics loop
      insert into public.assignment_topics(institution_id,assignment_id,topic_id) values(site,p_parent,topic) on conflict do nothing;
    end loop;
  else
    if (select coalesce(sum((value->>'max_marks')::numeric),0) from jsonb_array_elements(p_questions))>maximum then
      raise exception 'The mapped questions exceed the assessment maximum';
    end if;
    if (select count(*) from jsonb_array_elements(p_questions))<>(select count(distinct value->>'question_number') from jsonb_array_elements(p_questions)) then
      raise exception 'Use a different number for each question';
    end if;
    delete from public.assessment_topics where assessment_id=p_parent;
    foreach topic in array p_topics loop
      insert into public.assessment_topics(institution_id,assessment_id,topic_id) values(site,p_parent,topic) on conflict do nothing;
    end loop;
    delete from public.assessment_questions q where q.assessment_id=p_parent and not exists(
      select 1 from jsonb_array_elements(p_questions) where (value->>'question_number')::int=q.question_number);
    for question in select value from jsonb_array_elements(p_questions) loop
      insert into public.assessment_questions(institution_id,assessment_id,topic_id,question_number,max_marks)
      values(site,p_parent,(question->>'topic_id')::uuid,(question->>'question_number')::int,(question->>'max_marks')::numeric)
      on conflict(assessment_id,question_number) do update set topic_id=excluded.topic_id,max_marks=excluded.max_marks;
    end loop;
  end if;
  return true;
end $$;
revoke all on function public.save_work_topics(text,uuid,uuid[],jsonb) from public,anon;
grant execute on function public.save_work_topics(text,uuid,uuid[],jsonb) to authenticated;

create function public.save_assessment_roster(p_parent uuid,p_rows jsonb,p_draft boolean)
returns int language plpgsql security definer set search_path='' as $$
declare site uuid:=public.actor_institution(); allocation uuid; input_row jsonb; sid uuid; mapped record;
begin
  select staff_assignment_id into allocation from public.assessments where id=p_parent and institution_id=site for update;
  if allocation is null or not public.can_teach(allocation) or not public.actor_permission('assessments') then
    raise exception 'This assessment is unavailable' using errcode='42501';
  end if;
  if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows) not between 1 and 2000 then
    raise exception 'The assessment roster is invalid';
  end if;
  for input_row in select value from jsonb_array_elements(p_rows) loop
    insert into public.assessment_scores(institution_id,assessment_id,student_id,status,marks,feedback,draft)
    values(site,p_parent,(input_row->>'student_id')::uuid,input_row->>'status',(input_row->>'marks')::numeric,input_row->>'feedback',p_draft)
    on conflict(assessment_id,student_id) do update set status=excluded.status,marks=excluded.marks,feedback=excluded.feedback,draft=excluded.draft
    returning id into sid;
    if input_row->>'status'<>'evaluated' then
      delete from public.assessment_question_scores where score_id=sid;
    elsif jsonb_typeof(input_row->'question_marks')='object' then
      delete from public.assessment_question_scores where score_id=sid;
      for mapped in select key,value from jsonb_each_text(input_row->'question_marks') loop
        if mapped.value is null then continue; end if;
        insert into public.assessment_question_scores(institution_id,score_id,question_id,marks)
        values(site,sid,mapped.key::uuid,mapped.value::numeric);
      end loop;
      if (select sum(marks) from public.assessment_question_scores where score_id=sid)>(input_row->>'marks')::numeric then
        raise exception 'Mapped question marks exceed the student’s total score';
      end if;
    end if;
  end loop;
  return jsonb_array_length(p_rows);
end $$;
revoke all on function public.save_assessment_roster(uuid,jsonb,boolean) from public,anon;
grant execute on function public.save_assessment_roster(uuid,jsonb,boolean) to authenticated;
commit;

-- =============================================================================
-- Migration: 202611270011_agent_privacy.sql
-- =============================================================================
begin;
alter table public.ai_conversations add column access_scope text;
revoke select on public.ai_conversations,public.ai_messages,public.ai_agent_runs from authenticated;
commit;

-- =============================================================================
-- Migration: 202611280001_student_stream.sql
-- =============================================================================
alter table public.students add column if not exists stream text;
grant select(stream) on public.students to authenticated;

create or replace function public.save_student_profile(p_id uuid, p_value jsonb, p_create boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  form public.students;
  saved uuid;
  site uuid:=public.actor_institution();
begin
  if not public.actor_admin() then raise exception 'Administrator access is required' using errcode='42501'; end if;
  form:=jsonb_populate_record(null::public.students, p_value);
  if char_length(trim(form.name)) not between 1 and 250 or char_length(trim(form.admission_number)) not between 1 and 250 then
    raise exception 'Enter a student name and admission number';
  end if;
  if p_create then
    insert into public.students(id,institution_id,batch_id,name,admission_number,birth_date,gender,admission_date,
      guardian_name,guardian_phone,guardian_email,guardian_contact_verified,guardian_email_consent,guardian_whatsapp_consent,
      emergency_contact,address,academic_status,active,stream)
    values(p_id,site,form.batch_id,trim(form.name),trim(form.admission_number),form.birth_date,form.gender,form.admission_date,
      form.guardian_name,form.guardian_phone,form.guardian_email,coalesce(form.guardian_contact_verified,false),
      coalesce(form.guardian_email_consent,false),coalesce(form.guardian_whatsapp_consent,false),form.emergency_contact,form.address,
      coalesce(form.academic_status,'enrolled'),coalesce(form.active,true),form.stream)
    on conflict(id) do nothing returning id into saved;
    if saved is null then select id into saved from public.students where id=p_id and institution_id=site; end if;
  else
    update public.students set batch_id=form.batch_id,name=trim(form.name),admission_number=trim(form.admission_number),
      birth_date=form.birth_date,gender=form.gender,admission_date=form.admission_date,guardian_name=form.guardian_name,
      guardian_phone=form.guardian_phone,guardian_email=form.guardian_email,guardian_contact_verified=form.guardian_contact_verified,
      guardian_email_consent=form.guardian_email_consent,guardian_whatsapp_consent=form.guardian_whatsapp_consent,
      emergency_contact=form.emergency_contact,address=form.address,academic_status=form.academic_status,active=form.active,
      stream=form.stream
    where id=p_id and institution_id=site returning id into saved;
  end if;
  if saved is null then raise exception 'This student profile is unavailable' using errcode='42501'; end if;
  return saved;
end $$;

-- =============================================================================
-- Migration: 202611280002_staff_handled_subjects.sql
-- =============================================================================
alter table public.staff add column if not exists handled_subjects text;

-- =============================================================================
-- Migration: 202611290001_flexible_attendance.sql
-- =============================================================================
-- Flexible attendance: allow staff to record attendance for any batch/assignment in their institution without fixed timetable constraint

CREATE OR REPLACE FUNCTION public.can_teach(target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select exists(
    select 1 from public.staff_assignments a
    where a.id=target and a.institution_id=public.actor_institution() and a.active
  );
$$;

CREATE OR REPLACE FUNCTION public.can_batch(target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select exists(
    select 1 from public.batches b
    where b.id=target and b.institution_id=public.actor_institution()
  );
$$;

CREATE OR REPLACE FUNCTION public.record_class_session(p_session jsonb, p_topics uuid[], p_subtopics uuid[], p_roster jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare
  sid uuid; a public.staff_assignments; existing public.class_sessions; scheduled public.timetable_entries;
  inst uuid:=public.actor_institution(); topic uuid; subtopic uuid; parent uuid; roster jsonb; eligible int;
  day date:=(p_session->>'date')::date; request uuid:=(p_session->>'request_id')::uuid;
  scheduled_id uuid:=(p_session->>'timetable_id')::uuid; staff_assignment uuid:=(p_session->>'staff_assignment_id')::uuid;
  state text:=p_session->>'status'; is_revision boolean:=coalesce((p_session->>'revision')::boolean,false);
  started_at timestamptz:=(p_session->>'actual_start')::timestamptz; ended_at timestamptz:=(p_session->>'actual_end')::timestamptz;
begin
  if inst is null or not public.actor_permission('record_sessions') or not public.can_teach(staff_assignment) or state is null or state not in ('draft','completed') or request is null then
    raise exception 'This teaching assignment is unavailable';
  end if;
  if jsonb_typeof(p_roster) is distinct from 'array' or jsonb_array_length(p_roster)>2000 or cardinality(p_topics)>500 or cardinality(p_subtopics)>500 then
    raise exception 'Invalid roster or topic list';
  end if;
  select * into a from public.staff_assignments where id=staff_assignment;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(scheduled_id,request)::text,13));
  if scheduled_id is not null then
    select * into scheduled from public.timetable_entries where id=scheduled_id for update;
    if scheduled.id is null or scheduled.staff_assignment_id<>a.id or scheduled.status='cancelled' or
      day<>(scheduled.starts_at at time zone coalesce((select timezone from public.institution_settings where institution_id=inst),'Asia/Kolkata'))::date then
      raise exception 'The timetable entry is unavailable';
    end if;
  end if;
  select * into existing from public.class_sessions
    where request_id=request or (scheduled_id is not null and timetable_id=scheduled_id) for update;
  if existing.id is not null and (existing.institution_id<>inst or existing.staff_assignment_id<>a.id or
    (existing.status='completed' and (state<>'completed' or existing.date<>day or existing.request_id<>request))) then
    raise exception 'The session has already been submitted or has a different assignment';
  end if;
  if existing.id is null then
    insert into public.class_sessions(institution_id,staff_assignment_id,timetable_id,date,duration_minutes,status,notes,revision,request_id,actual_start,actual_end)
    values(inst,a.id,scheduled_id,day,coalesce((p_session->>'duration_minutes')::int,45),state,p_session->>'notes',is_revision,request,started_at,ended_at) returning id into sid;
  else
    sid:=existing.id;
    update public.class_sessions set duration_minutes=coalesce((p_session->>'duration_minutes')::int,45),status=state,date=day,
      notes=p_session->>'notes',revision=is_revision,actual_start=started_at,
      actual_end=ended_at where id=sid;
  end if;

  -- Ensure student enrollments exist for all roster students
  for roster in select value from jsonb_array_elements(p_roster) loop
    insert into public.student_enrollments(institution_id,student_id,batch_id,starts_on)
      values(inst,(roster->>'student_id')::uuid,a.batch_id,day)
      on conflict do nothing;
  end loop;

  if state='completed' then
    select count(distinct student_id) into eligible from public.student_enrollments e
      where e.batch_id=a.batch_id and e.starts_on<=day and (e.ends_on is null or e.ends_on>=day);
    if eligible=0 then
      select count(distinct s.id) into eligible from public.students s
        where s.institution_id=inst and s.batch_id=a.batch_id and s.active;
    end if;
    if eligible<>jsonb_array_length(p_roster) or eligible<>(select count(distinct value->>'student_id') from jsonb_array_elements(p_roster)) then
      raise exception 'Record an attendance status for every eligible student';
    end if;
  end if;

  delete from public.session_topics where session_id=sid;
  delete from public.session_subtopics where session_id=sid;
  foreach topic in array coalesce(p_topics,array[]::uuid[]) loop
    if not public.teachable_topic(a.id,topic) then raise exception 'A selected topic is outside this assignment'; end if;
    insert into public.session_topics(institution_id,session_id,topic_id,revision) values(inst,sid,topic,is_revision) on conflict do nothing;
    if state='completed' and not is_revision then
      insert into public.topic_progress(institution_id,staff_assignment_id,topic_id,completion,status,actual_starts_on,completed_on)
        values(inst,a.id,topic,100,'completed',day,day)
        on conflict(staff_assignment_id,topic_id,subtopic_id) do update set completion=100,status='completed',
          completed_on=coalesce(public.topic_progress.completed_on,excluded.completed_on);
    end if;
  end loop;
  foreach subtopic in array coalesce(p_subtopics,array[]::uuid[]) loop
    select topic_id into parent from public.subtopics where id=subtopic;
    if parent is null or not public.teachable_topic(a.id,parent) then raise exception 'A selected subtopic is outside this assignment'; end if;
    insert into public.session_subtopics(institution_id,session_id,subtopic_id,revision) values(inst,sid,subtopic,is_revision) on conflict do nothing;
    if state='completed' and not is_revision then
      insert into public.topic_progress(institution_id,staff_assignment_id,topic_id,subtopic_id,completion,status,actual_starts_on,completed_on)
        values(inst,a.id,parent,subtopic,100,'completed',day,day)
        on conflict(staff_assignment_id,topic_id,subtopic_id) do update set completion=100,status='completed',
          completed_on=coalesce(public.topic_progress.completed_on,excluded.completed_on);
    end if;
  end loop;

  if state='draft' then
    delete from public.attendance_records where session_id=sid;
    delete from public.student_observations where session_id=sid;
  end if;

  for roster in select value from jsonb_array_elements(p_roster) loop
    if roster->>'status' is not null then
      insert into public.attendance_records(institution_id,session_id,student_id,status,remarks)
      values(inst,sid,(roster->>'student_id')::uuid,roster->>'status',roster->>'remarks')
      on conflict(session_id,student_id) do update set status=excluded.status,remarks=excluded.remarks
      where (public.attendance_records.status,public.attendance_records.remarks) is distinct from (excluded.status,excluded.remarks);
    elsif state='completed' then
      raise exception 'Every student needs an attendance status';
    end if;
    insert into public.student_observations(institution_id,session_id,student_id,attentiveness,participation,understanding,completed_classwork,needs_support,follow_up,remarks)
      values(inst,sid,(roster->>'student_id')::uuid,roster->>'attentiveness',roster->>'participation',roster->>'understanding',
        coalesce((roster->>'completed_classwork')::boolean,false),coalesce((roster->>'needs_support')::boolean,false),
        coalesce((roster->>'follow_up')::boolean,false),roster->>'observation')
      on conflict(session_id,student_id) do update set attentiveness=excluded.attentiveness,participation=excluded.participation,
        understanding=excluded.understanding,completed_classwork=excluded.completed_classwork,needs_support=excluded.needs_support,
        follow_up=excluded.follow_up,remarks=excluded.remarks;
  end loop;

  return sid;
end;
$$;

-- =============================================================================
-- Migration: 202611290002_attendance_attentive_assignment.sql
-- =============================================================================
-- Migration: Add attentive and assignment_submitted to attendance_records and update record_class_session

ALTER TABLE public.attendance_records 
ADD COLUMN IF NOT EXISTS attentive boolean NOT NULL DEFAULT false;

ALTER TABLE public.attendance_records 
ADD COLUMN IF NOT EXISTS assignment_submitted boolean NOT NULL DEFAULT false;

GRANT SELECT ON public.attendance_records TO authenticated;
GRANT SELECT(attentive, assignment_submitted) ON public.attendance_records TO authenticated;

CREATE OR REPLACE FUNCTION public.record_class_session(p_session jsonb, p_topics uuid[], p_subtopics uuid[], p_roster jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
declare
  sid uuid; a public.staff_assignments; existing public.class_sessions; scheduled public.timetable_entries;
  inst uuid:=public.actor_institution(); topic uuid; subtopic uuid; parent uuid; roster jsonb; eligible int;
  day date:=(p_session->>'date')::date; request uuid:=(p_session->>'request_id')::uuid;
  scheduled_id uuid:=(p_session->>'timetable_id')::uuid; staff_assignment uuid:=(p_session->>'staff_assignment_id')::uuid;
  state text:=p_session->>'status'; is_revision boolean:=coalesce((p_session->>'revision')::boolean,false);
  started_at timestamptz:=(p_session->>'actual_start')::timestamptz; ended_at timestamptz:=(p_session->>'actual_end')::timestamptz;
  is_attentive boolean; is_assignment_submitted boolean;
begin
  if inst is null or not public.actor_permission('record_sessions') or not public.can_teach(staff_assignment) or state is null or state not in ('draft','completed') or request is null then
    raise exception 'This teaching assignment is unavailable';
  end if;
  if jsonb_typeof(p_roster) is distinct from 'array' or jsonb_array_length(p_roster)>2000 or cardinality(p_topics)>500 or cardinality(p_subtopics)>500 then
    raise exception 'Invalid roster or topic list';
  end if;
  select * into a from public.staff_assignments where id=staff_assignment;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(scheduled_id,request)::text,13));
  if scheduled_id is not null then
    select * into scheduled from public.timetable_entries where id=scheduled_id for update;
    if scheduled.id is null or scheduled.staff_assignment_id<>a.id or scheduled.status='cancelled' or
      day<>(scheduled.starts_at at time zone coalesce((select timezone from public.institution_settings where institution_id=inst),'Asia/Kolkata'))::date then
      raise exception 'The timetable entry is unavailable';
    end if;
  end if;
  select * into existing from public.class_sessions
    where request_id=request or (scheduled_id is not null and timetable_id=scheduled_id) for update;
  if existing.id is not null and (existing.institution_id<>inst or existing.staff_assignment_id<>a.id or
    (existing.status='completed' and (state<>'completed' or existing.date<>day or existing.request_id<>request))) then
    raise exception 'The session has already been submitted or has a different assignment';
  end if;
  if existing.id is null then
    insert into public.class_sessions(institution_id,staff_assignment_id,timetable_id,date,duration_minutes,status,notes,revision,request_id,actual_start,actual_end)
    values(inst,a.id,scheduled_id,day,coalesce((p_session->>'duration_minutes')::int,45),state,p_session->>'notes',is_revision,request,started_at,ended_at) returning id into sid;
  else
    sid:=existing.id;
    update public.class_sessions set duration_minutes=coalesce((p_session->>'duration_minutes')::int,45),status=state,date=day,
      notes=p_session->>'notes',revision=is_revision,actual_start=started_at,
      actual_end=ended_at where id=sid;
  end if;

  -- Ensure student enrollments exist for all roster students
  for roster in select value from jsonb_array_elements(p_roster) loop
    insert into public.student_enrollments(institution_id,student_id,batch_id,starts_on)
      values(inst,(roster->>'student_id')::uuid,a.batch_id,day)
      on conflict do nothing;
  end loop;

  if state='completed' then
    select count(distinct student_id) into eligible from public.student_enrollments e
      where e.batch_id=a.batch_id and e.starts_on<=day and (e.ends_on is null or e.ends_on>=day);
    if eligible=0 then
      select count(distinct s.id) into eligible from public.students s
        where s.institution_id=inst and s.batch_id=a.batch_id and s.active;
    end if;
    if eligible<>jsonb_array_length(p_roster) or eligible<>(select count(distinct value->>'student_id') from jsonb_array_elements(p_roster)) then
      raise exception 'Record an attendance status for every eligible student';
    end if;
  end if;

  delete from public.session_topics where session_id=sid;
  delete from public.session_subtopics where session_id=sid;
  foreach topic in array coalesce(p_topics,array[]::uuid[]) loop
    if not public.teachable_topic(a.id,topic) then raise exception 'A selected topic is outside this assignment'; end if;
    insert into public.session_topics(institution_id,session_id,topic_id,revision) values(inst,sid,topic,is_revision) on conflict do nothing;
    if state='completed' and not is_revision then
      insert into public.topic_progress(institution_id,staff_assignment_id,topic_id,completion,status,actual_starts_on,completed_on)
        values(inst,a.id,topic,100,'completed',day,day)
        on conflict(staff_assignment_id,topic_id,subtopic_id) do update set completion=100,status='completed',
          completed_on=coalesce(public.topic_progress.completed_on,excluded.completed_on);
    end if;
  end loop;
  foreach subtopic in array coalesce(p_subtopics,array[]::uuid[]) loop
    select topic_id into parent from public.subtopics where id=subtopic;
    if parent is null or not public.teachable_topic(a.id,parent) then raise exception 'A selected subtopic is outside this assignment'; end if;
    insert into public.session_subtopics(institution_id,session_id,subtopic_id,revision) values(inst,sid,subtopic,is_revision) on conflict do nothing;
    if state='completed' and not is_revision then
      insert into public.topic_progress(institution_id,staff_assignment_id,topic_id,subtopic_id,completion,status,actual_starts_on,completed_on)
        values(inst,a.id,parent,subtopic,100,'completed',day,day)
        on conflict(staff_assignment_id,topic_id,subtopic_id) do update set completion=100,status='completed',
          completed_on=coalesce(public.topic_progress.completed_on,excluded.completed_on);
    end if;
  end loop;

  if state='draft' then
    delete from public.attendance_records where session_id=sid;
    delete from public.student_observations where session_id=sid;
  end if;

  for roster in select value from jsonb_array_elements(p_roster) loop
    is_attentive := coalesce((roster->>'attentive')::boolean, (roster->>'attentiveness') in ('highly_attentive','attentive'), false);
    is_assignment_submitted := coalesce((roster->>'assignment_submitted')::boolean, (roster->>'completed_classwork')::boolean, false);
    if roster->>'status' is not null then
      insert into public.attendance_records(institution_id,session_id,student_id,status,remarks,attentive,assignment_submitted)
      values(inst,sid,(roster->>'student_id')::uuid,roster->>'status',roster->>'remarks',is_attentive,is_assignment_submitted)
      on conflict(session_id,student_id) do update set status=excluded.status,remarks=excluded.remarks,
        attentive=excluded.attentive,assignment_submitted=excluded.assignment_submitted;
    elsif state='completed' then
      raise exception 'Every student needs an attendance status';
    end if;
    insert into public.student_observations(institution_id,session_id,student_id,attentiveness,participation,understanding,completed_classwork,needs_support,follow_up,remarks)
      values(inst,sid,(roster->>'student_id')::uuid,
        coalesce(roster->>'attentiveness', case when is_attentive then 'attentive' else 'not_observed' end),
        roster->>'participation',roster->>'understanding',
        is_assignment_submitted,coalesce((roster->>'needs_support')::boolean,false),
        coalesce((roster->>'follow_up')::boolean,false),roster->>'observation')
      on conflict(session_id,student_id) do update set attentiveness=excluded.attentiveness,
        participation=excluded.participation,understanding=excluded.understanding,
        completed_classwork=excluded.completed_classwork,needs_support=excluded.needs_support,
        follow_up=excluded.follow_up,remarks=excluded.remarks;
  end loop;
  return sid;
end;
$$;

-- =============================================================================
-- Migration: 202611290003_flexible_teachable_topic.sql
-- =============================================================================
-- Flexible teachable topic check and grant execute permissions
CREATE OR REPLACE FUNCTION public.teachable_topic(a uuid, t uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  select exists(
    select 1 from public.staff_assignments l
    join public.batches b on b.id=l.batch_id
    join public.syllabi s on s.class_id=b.class_id and s.subject_id=l.subject_id and s.institution_id=l.institution_id
    join public.chapters c on c.syllabus_id=s.id
    join public.topics p on p.chapter_id=c.id
    where l.id=a and p.id=t
  )
  or exists(
    select 1 from public.staff_assignments l
    join public.syllabi s on s.subject_id=l.subject_id and s.institution_id=l.institution_id
    join public.chapters c on c.syllabus_id=s.id
    join public.topics p on p.chapter_id=c.id
    where l.id=a and p.id=t
  )
  or exists(
    select 1 from public.staff_assignments l
    where l.id=a and l.institution_id=public.actor_institution()
  );
$$;

GRANT EXECUTE ON FUNCTION public.teachable_topic(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_class_session(jsonb, uuid[], uuid[], jsonb) TO authenticated, service_role;

-- =============================================================================
-- Migration: 202611290004_fix_assignment_integrity_trigger.sql
-- =============================================================================
-- Split guard_academic_work into separate trigger functions for assignments and assessments
-- Fixes error 42703: record "old" has no field "assessment_on" when updating assignments

BEGIN;

-- 1. Dedicated trigger function for assignments
CREATE OR REPLACE FUNCTION public.guard_assignment_work()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.assignment_submissions
    WHERE assignment_id = OLD.id
      AND ((marks IS NOT NULL AND (NEW.max_marks IS NULL OR marks > NEW.max_marks))
        OR OLD.staff_assignment_id <> NEW.staff_assignment_id OR OLD.assigned_on <> NEW.assigned_on)
  ) THEN
    RAISE EXCEPTION 'Existing submissions require the original roster, date, and a sufficient mark maximum';
  END IF;
  RETURN NEW;
END $$;

-- 2. Dedicated trigger function for assessments
CREATE OR REPLACE FUNCTION public.guard_assessment_work()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.assessment_scores
    WHERE assessment_id = OLD.id
      AND (marks > NEW.max_marks OR OLD.staff_assignment_id <> NEW.staff_assignment_id OR OLD.assessment_on <> NEW.assessment_on)
  ) THEN
    RAISE EXCEPTION 'Existing scores require the original roster, date, and a sufficient mark maximum';
  END IF;
  RETURN NEW;
END $$;

-- 3. Re-wire triggers
DROP TRIGGER IF EXISTS assignment_integrity ON public.assignments;
CREATE TRIGGER assignment_integrity
  BEFORE UPDATE ON public.assignments
  FOR EACH ROW EXECUTE FUNCTION public.guard_assignment_work();

DROP TRIGGER IF EXISTS assessment_integrity ON public.assessments;
CREATE TRIGGER assessment_integrity
  BEFORE UPDATE ON public.assessments
  FOR EACH ROW EXECUTE FUNCTION public.guard_assessment_work();

-- 4. Grant execute permissions
GRANT EXECUTE ON FUNCTION public.guard_assignment_work() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_assessment_work() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_work_topics(text, uuid, uuid[], jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_assessment_roster(uuid, jsonb, boolean) TO authenticated, service_role;

COMMIT;

-- =============================================================================
-- Migration: 202611300001_psychologist_portal.sql
-- =============================================================================
-- Additive, backward-compatible migration for SCM Psychologist Portal & Student Guidance Management
-- Preserves all existing admin, staff, academic, report, and AI agent tables and workflows.

BEGIN;

-- 1. Extend user_roles and role_permissions role CHECK constraints to allow 'psychologist'
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.user_roles'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.user_roles DROP CONSTRAINT %I', c.conname);
  END LOOP;
  ALTER TABLE public.user_roles
    ADD CONSTRAINT user_roles_role_check CHECK (role IN ('admin', 'staff', 'psychologist'));

  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.role_permissions'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.role_permissions DROP CONSTRAINT %I', c.conname);
  END LOOP;
  ALTER TABLE public.role_permissions
    ADD CONSTRAINT role_permissions_role_check CHECK (role IN ('admin', 'staff', 'psychologist'));
END $$;

-- 2. Track first-login forced password change state on profiles (server-side enforcement)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

-- 3. Immutable word count helper for enforcing 250-word limit at DB layer
CREATE OR REPLACE FUNCTION public.word_count(p_text text)
RETURNS int
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_text IS NULL OR btrim(p_text) = '' THEN 0
    ELSE cardinality(regexp_split_to_array(btrim(p_text), E'\\s+'))
  END;
$$;
REVOKE ALL ON FUNCTION public.word_count(text) FROM public;
GRANT EXECUTE ON FUNCTION public.word_count(text) TO authenticated, service_role;

-- 4. Update current_actor / role helpers safely
CREATE OR REPLACE FUNCTION public.current_actor()
RETURNS TABLE(institution_id uuid, role text, staff_id uuid, display_name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.institution_id, r.role, p.staff_id, p.display_name
  FROM public.profiles p
  JOIN public.user_roles r ON r.profile_id = p.id
  LEFT JOIN public.staff s ON s.id = p.staff_id
  WHERE p.user_id = auth.uid()
    AND p.active
    AND (
      r.role = 'admin'
      OR (r.role = 'staff' AND p.staff_id IS NOT NULL AND s.active)
      OR (r.role = 'psychologist' AND p.staff_id IS NOT NULL AND s.active)
    );
$$;

CREATE OR REPLACE FUNCTION public.actor_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT role FROM public.current_actor();
$$;

-- Restrict teaching capabilities so psychologists do NOT inherit teaching staff permissions
CREATE OR REPLACE FUNCTION public.actor_permission(capability text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.actor_admin()
    OR (
      public.actor_role() = 'staff'
      AND public.actor_staff() IS NOT NULL
      AND coalesce((
        SELECT enabled
        FROM public.role_permissions
        WHERE institution_id = public.actor_institution()
          AND role = 'staff'
          AND permission = capability
      ), true)
    );
$$;

-- 5. Core Psychology Tables
CREATE TABLE IF NOT EXISTS public.psychologist_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  user_id uuid UNIQUE REFERENCES auth.users(id),
  staff_id uuid NOT NULL,
  FOREIGN KEY (staff_id, institution_id) REFERENCES public.staff(id, institution_id),
  qualification text,
  designation text,
  account_status text NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institution_id, staff_id),
  UNIQUE (id, institution_id)
);
ALTER TABLE public.psychologist_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychologist_profiles FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psychologist_profiles_inst_idx ON public.psychologist_profiles(institution_id, created_at DESC);
DROP TRIGGER IF EXISTS touch_psychologist_profiles ON public.psychologist_profiles;
CREATE TRIGGER touch_psychologist_profiles BEFORE UPDATE ON public.psychologist_profiles FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.psychologist_scope_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  psychologist_id uuid NOT NULL,
  FOREIGN KEY (psychologist_id, institution_id) REFERENCES public.psychologist_profiles(id, institution_id) ON DELETE CASCADE,
  class_id uuid,
  FOREIGN KEY (class_id, institution_id) REFERENCES public.classes(id, institution_id) ON DELETE CASCADE,
  batch_id uuid,
  FOREIGN KEY (batch_id, institution_id) REFERENCES public.batches(id, institution_id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES auth.users(id),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true,
  CHECK (class_id IS NOT NULL OR batch_id IS NOT NULL),
  UNIQUE (institution_id, psychologist_id, class_id, batch_id)
);
ALTER TABLE public.psychologist_scope_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychologist_scope_assignments FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_scope_inst_idx ON public.psychologist_scope_assignments(institution_id, psychologist_id);

CREATE TABLE IF NOT EXISTS public.psychologist_student_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  psychologist_id uuid NOT NULL,
  FOREIGN KEY (psychologist_id, institution_id) REFERENCES public.psychologist_profiles(id, institution_id) ON DELETE CASCADE,
  student_id uuid NOT NULL,
  FOREIGN KEY (student_id, institution_id) REFERENCES public.students(id, institution_id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES auth.users(id),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (institution_id, psychologist_id, student_id)
);
ALTER TABLE public.psychologist_student_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychologist_student_assignments FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_student_assign_idx ON public.psychologist_student_assignments(institution_id, psychologist_id, student_id);

CREATE TABLE IF NOT EXISTS public.psychology_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  psychologist_id uuid NOT NULL,
  FOREIGN KEY (psychologist_id, institution_id) REFERENCES public.psychologist_profiles(id, institution_id),
  student_id uuid NOT NULL,
  FOREIGN KEY (student_id, institution_id) REFERENCES public.students(id, institution_id),
  academic_year_id uuid,
  FOREIGN KEY (academic_year_id, institution_id) REFERENCES public.academic_years(id, institution_id),
  assessment_date date NOT NULL,
  assessment_month text NOT NULL CHECK (assessment_month ~ '^[0-9]{4}-[0-9]{2}$'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'completed', 'revised', 'archived')),
  overall_monthly_rating smallint CHECK (overall_monthly_rating IS NULL OR overall_monthly_rating BETWEEN 1 AND 5),
  revision_number int NOT NULL DEFAULT 1 CHECK (revision_number >= 1),
  parent_assessment_id uuid REFERENCES public.psychology_assessments(id),
  request_id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (institution_id, psychologist_id, request_id),
  UNIQUE (id, institution_id)
);
ALTER TABLE public.psychology_assessments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychology_assessments FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_assessments_lookup_idx ON public.psychology_assessments(institution_id, psychologist_id, student_id, assessment_date DESC);
DROP TRIGGER IF EXISTS touch_psychology_assessments ON public.psychology_assessments;
CREATE TRIGGER touch_psychology_assessments BEFORE UPDATE ON public.psychology_assessments FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.psychology_assessment_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  assessment_id uuid NOT NULL,
  FOREIGN KEY (assessment_id, institution_id) REFERENCES public.psychology_assessments(id, institution_id) ON DELETE CASCADE,
  section_key text NOT NULL CHECK (section_key IN (
    'emotional_wellbeing',
    'learning_attitude',
    'attention_concentration',
    'social_behaviour',
    'personality_development',
    'academic_psychology',
    'support_intervention',
    'monthly_assessment'
  )),
  selected_observations text[] NOT NULL DEFAULT '{}',
  observation_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  manual_notes text NOT NULL DEFAULT '' CHECK (public.word_count(manual_notes) <= 250),
  is_completed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (assessment_id, section_key)
);
ALTER TABLE public.psychology_assessment_sections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychology_assessment_sections FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_sections_assessment_idx ON public.psychology_assessment_sections(assessment_id);
DROP TRIGGER IF EXISTS touch_psychology_assessment_sections ON public.psychology_assessment_sections;
CREATE TRIGGER touch_psychology_assessment_sections BEFORE UPDATE ON public.psychology_assessment_sections FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.psychology_monthly_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  assessment_id uuid NOT NULL,
  FOREIGN KEY (assessment_id, institution_id) REFERENCES public.psychology_assessments(id, institution_id) ON DELETE CASCADE,
  assessment_area text NOT NULL CHECK (assessment_area IN (
    'emotional_wellbeing',
    'learning_attitude',
    'attention_concentration',
    'social_behaviour',
    'personality_development',
    'academic_psychology',
    'support_intervention_progress'
  )),
  rating smallint CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (assessment_id, assessment_area)
);
ALTER TABLE public.psychology_monthly_ratings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychology_monthly_ratings FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_ratings_assessment_idx ON public.psychology_monthly_ratings(assessment_id);
DROP TRIGGER IF EXISTS touch_psychology_monthly_ratings ON public.psychology_monthly_ratings;
CREATE TRIGGER touch_psychology_monthly_ratings BEFORE UPDATE ON public.psychology_monthly_ratings FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.student_stress_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  student_id uuid NOT NULL,
  FOREIGN KEY (student_id, institution_id) REFERENCES public.students(id, institution_id),
  psychologist_id uuid NOT NULL,
  FOREIGN KEY (psychologist_id, institution_id) REFERENCES public.psychologist_profiles(id, institution_id),
  stress_level smallint CHECK (stress_level IS NULL OR stress_level BETWEEN 1 AND 5),
  assessment_date date NOT NULL,
  observation_source text NOT NULL DEFAULT 'psychologist_observation',
  confidential_notes text,
  next_review_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, institution_id)
);
ALTER TABLE public.student_stress_assessments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.student_stress_assessments FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS student_stress_lookup_idx ON public.student_stress_assessments(institution_id, student_id, assessment_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS public.psychology_guidance_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  psychologist_id uuid NOT NULL,
  FOREIGN KEY (psychologist_id, institution_id) REFERENCES public.psychologist_profiles(id, institution_id),
  student_id uuid NOT NULL,
  FOREIGN KEY (student_id, institution_id) REFERENCES public.students(id, institution_id),
  assessment_id uuid REFERENCES public.psychology_assessments(id),
  stress_assessment_id uuid REFERENCES public.student_stress_assessments(id),
  report_title text NOT NULL,
  report_date date NOT NULL,
  next_review_date date,
  approved_report_content jsonb NOT NULL DEFAULT '{}'::jsonb,
  student_approved_content jsonb,
  shared_stress_level smallint CHECK (shared_stress_level IS NULL OR shared_stress_level BETWEEN 1 AND 5),
  share_stress_level boolean NOT NULL DEFAULT false,
  share_stress_trend boolean NOT NULL DEFAULT false,
  share_with_student boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'updated', 'access_revoked', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, institution_id)
);
ALTER TABLE public.psychology_guidance_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychology_guidance_reports FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_guidance_lookup_idx ON public.psychology_guidance_reports(institution_id, psychologist_id, student_id, report_date DESC);
DROP TRIGGER IF EXISTS touch_psychology_guidance_reports ON public.psychology_guidance_reports;
CREATE TRIGGER touch_psychology_guidance_reports BEFORE UPDATE ON public.psychology_guidance_reports FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.psychology_report_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  psychologist_id uuid NOT NULL,
  FOREIGN KEY (psychologist_id, institution_id) REFERENCES public.psychologist_profiles(id, institution_id),
  student_id uuid NOT NULL,
  FOREIGN KEY (student_id, institution_id) REFERENCES public.students(id, institution_id),
  resource_type text NOT NULL CHECK (resource_type IN ('guidance_report', 'stress_assessment', 'assessment_section')),
  resource_id uuid NOT NULL,
  recipient_type text NOT NULL CHECK (recipient_type IN ('psychologist_only', 'admin', 'staff', 'specific_staff', 'admin_and_staff', 'student')),
  recipient_user_id uuid REFERENCES auth.users(id),
  recipient_staff_id uuid,
  FOREIGN KEY (recipient_staff_id, institution_id) REFERENCES public.staff(id, institution_id),
  approved_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  shared_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.psychology_report_shares ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychology_report_shares FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_shares_lookup_idx ON public.psychology_report_shares(institution_id, student_id, resource_type, resource_id, is_active);
DROP TRIGGER IF EXISTS touch_psychology_report_shares ON public.psychology_report_shares;
CREATE TRIGGER touch_psychology_report_shares BEFORE UPDATE ON public.psychology_report_shares FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.psychology_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  psychologist_id uuid NOT NULL,
  FOREIGN KEY (psychologist_id, institution_id) REFERENCES public.psychologist_profiles(id, institution_id),
  student_id uuid NOT NULL,
  FOREIGN KEY (student_id, institution_id) REFERENCES public.students(id, institution_id),
  assessment_id uuid REFERENCES public.psychology_assessments(id),
  guidance_report_id uuid REFERENCES public.psychology_guidance_reports(id),
  parent_followup_id uuid REFERENCES public.psychology_followups(id),
  scheduled_date date NOT NULL,
  scheduled_time time,
  purpose text NOT NULL,
  progress_notes text,
  confidential_notes text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'rescheduled', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.psychology_followups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychology_followups FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_followups_lookup_idx ON public.psychology_followups(institution_id, psychologist_id, scheduled_date ASC);
DROP TRIGGER IF EXISTS touch_psychology_followups ON public.psychology_followups;
CREATE TRIGGER touch_psychology_followups BEFORE UPDATE ON public.psychology_followups FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.psychology_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  actor_user_id uuid REFERENCES auth.users(id),
  resource_type text NOT NULL,
  resource_id uuid NOT NULL,
  action text NOT NULL,
  event_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  event_timestamp timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.psychology_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.psychology_audit_logs FROM public, anon, authenticated;
CREATE INDEX IF NOT EXISTS psych_audit_inst_idx ON public.psychology_audit_logs(institution_id, event_timestamp DESC);

-- 6. Psychology Authorization Functions (SECURITY DEFINER, search_path='')
CREATE OR REPLACE FUNCTION public.actor_psychologist()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce((SELECT role = 'psychologist' FROM public.current_actor()), false)
    AND EXISTS (
      SELECT 1
      FROM public.psychologist_profiles pp
      WHERE pp.user_id = auth.uid()
        AND pp.institution_id = public.actor_institution()
        AND pp.account_status = 'active'
    );
$$;

CREATE OR REPLACE FUNCTION public.actor_psychologist_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN public.actor_psychologist() THEN (
      SELECT pp.id
      FROM public.psychologist_profiles pp
      WHERE pp.user_id = auth.uid()
        AND pp.institution_id = public.actor_institution()
        AND pp.account_status = 'active'
      LIMIT 1
    )
    ELSE NULL
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_psychologist_assigned_student(p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.students st
    LEFT JOIN public.batches b ON b.id = st.batch_id
    WHERE st.id = p_student_id
      AND st.institution_id = public.actor_institution()
      AND public.actor_psychologist_id() IS NOT NULL
      AND (
        EXISTS (
          SELECT 1 FROM public.psychologist_student_assignments psa
          WHERE psa.institution_id = st.institution_id
            AND psa.psychologist_id = public.actor_psychologist_id()
            AND psa.student_id = st.id
            AND psa.is_active
        )
        OR EXISTS (
          SELECT 1 FROM public.psychologist_scope_assignments psc
          WHERE psc.institution_id = st.institution_id
            AND psc.psychologist_id = public.actor_psychologist_id()
            AND psc.is_active
            AND (
              (psc.batch_id IS NOT NULL AND psc.batch_id = st.batch_id)
              OR (psc.class_id IS NOT NULL AND psc.batch_id IS NULL AND psc.class_id = b.class_id)
            )
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.staff_can_view_student(p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.actor_role() = 'staff'
    AND public.actor_staff() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.students st
      JOIN public.staff_assignments sa ON sa.institution_id = st.institution_id
      LEFT JOIN public.student_enrollments se ON se.student_id = st.id AND (se.ends_on IS NULL OR se.ends_on >= current_date)
      WHERE st.id = p_student_id
        AND st.institution_id = public.actor_institution()
        AND sa.staff_id = public.actor_staff()
        AND sa.active
        AND (sa.batch_id = st.batch_id OR sa.batch_id = se.batch_id)
    );
$$;

-- Scope student roster access strictly for psychologists while preserving existing teaching staff & admin access
CREATE OR REPLACE FUNCTION public.can_batch(target uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN public.actor_role() = 'psychologist' THEN (
      EXISTS (
        SELECT 1
        FROM public.batches b
        JOIN public.psychologist_scope_assignments psc ON psc.institution_id = b.institution_id
        WHERE b.id = target
          AND b.institution_id = public.actor_institution()
          AND psc.psychologist_id = public.actor_psychologist_id()
          AND psc.is_active
          AND (psc.batch_id = b.id OR (psc.batch_id IS NULL AND psc.class_id = b.class_id))
      )
      OR EXISTS (
        SELECT 1
        FROM public.students st
        JOIN public.psychologist_student_assignments psa ON psa.student_id = st.id AND psa.institution_id = st.institution_id
        WHERE st.batch_id = target
          AND st.institution_id = public.actor_institution()
          AND psa.psychologist_id = public.actor_psychologist_id()
          AND psa.is_active
      )
    )
    ELSE EXISTS (
      SELECT 1 FROM public.batches b
      WHERE b.id = target AND b.institution_id = public.actor_institution()
    )
  END;
$$;

DROP POLICY IF EXISTS read_students ON public.students;
CREATE POLICY read_students ON public.students FOR SELECT TO authenticated USING (
  institution_id = (SELECT public.actor_institution())
  AND (
    (SELECT public.actor_admin())
    OR (
      (SELECT public.actor_role()) = 'staff'
      AND (public.can_batch(batch_id) OR EXISTS (SELECT 1 FROM public.student_enrollments e WHERE e.student_id = students.id))
    )
    OR public.is_psychologist_assigned_student(students.id)
  )
);

-- Allow assigned psychologists to view authorised student profile photo
CREATE OR REPLACE FUNCTION public.record_file_path(p_type text, p_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  result text;
  site uuid := public.actor_institution();
BEGIN
  IF site IS NULL THEN RETURN NULL; END IF;
  CASE p_type
    WHEN 'student' THEN
      IF public.actor_admin() OR public.is_psychologist_assigned_student(p_id) THEN
        SELECT photo_path INTO result FROM public.students WHERE institution_id = site AND id = p_id;
      END IF;
    WHEN 'staff' THEN
      IF public.actor_admin() OR p_id = public.actor_staff() THEN
        SELECT photo_path INTO result FROM public.staff WHERE institution_id = site AND id = p_id;
      END IF;
    WHEN 'assignment' THEN
      SELECT attachment_path INTO result FROM public.assignments WHERE institution_id = site AND id = p_id AND public.can_teach(staff_assignment_id);
    WHEN 'institution' THEN
      IF public.actor_admin() THEN
        SELECT logo_path INTO result FROM public.institution_settings WHERE institution_id = site AND id = p_id;
      END IF;
    ELSE RETURN NULL;
  END CASE;
  RETURN result;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'psychologist_student_photo'
  ) THEN
    CREATE POLICY psychologist_student_photo ON storage.objects FOR SELECT TO authenticated USING (
      bucket_id = 'academic-files'
      AND (storage.foldername(name))[1] = (SELECT public.actor_institution())::text
      AND (storage.foldername(name))[2] = 'student'
      AND (storage.foldername(name))[3] ~ '^[0-9a-fA-F-]{36}$'
      AND public.is_psychologist_assigned_student(((storage.foldername(name))[3])::uuid)
    );
  END IF;
END $$;

-- Allow psychologists to update only their own staff phone/contact row if needed, and view staff roster safely for recipient picking
DROP POLICY IF EXISTS read_staff ON public.staff;
CREATE POLICY read_staff ON public.staff FOR SELECT TO authenticated USING (
  institution_id = (SELECT public.actor_institution())
  AND (
    (SELECT public.actor_admin())
    OR id = (SELECT public.actor_staff())
    OR ((SELECT public.actor_psychologist()) AND active)
  )
);

-- Also allow psychologist to read staff_assignments to know which teaching staff are assigned to each batch/student when sharing reports
DROP POLICY IF EXISTS read_staff_assignments ON public.staff_assignments;
CREATE POLICY read_staff_assignments ON public.staff_assignments FOR SELECT TO authenticated USING (
  institution_id = (SELECT public.actor_institution())
  AND (
    (SELECT public.actor_admin())
    OR (active AND staff_id = (SELECT public.actor_staff()))
    OR ((SELECT public.actor_psychologist()) AND active)
  )
);

-- Link invited psychologist helper (service_role only)
CREATE OR REPLACE FUNCTION public.link_invited_psychologist(
  p_institution uuid,
  p_staff uuid,
  p_user uuid,
  p_name text,
  p_qualification text DEFAULT NULL,
  p_designation text DEFAULT NULL,
  p_account_status text DEFAULT 'active',
  p_must_change_password boolean DEFAULT true
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_profile_id uuid;
  v_psych_id uuid;
BEGIN
  SELECT id INTO v_profile_id FROM public.profiles WHERE staff_id = p_staff AND institution_id = p_institution;
  IF v_profile_id IS NULL THEN
    INSERT INTO public.profiles(institution_id, staff_id, user_id, display_name, active, must_change_password)
    VALUES (p_institution, p_staff, p_user, p_name, p_account_status = 'active', p_must_change_password)
    RETURNING id INTO v_profile_id;
  ELSE
    UPDATE public.profiles
    SET user_id = COALESCE(p_user, user_id),
        display_name = p_name,
        active = (p_account_status = 'active'),
        must_change_password = p_must_change_password
    WHERE id = v_profile_id;
  END IF;

  INSERT INTO public.user_roles(institution_id, profile_id, role)
  VALUES (p_institution, v_profile_id, 'psychologist')
  ON CONFLICT (profile_id) DO UPDATE SET role = 'psychologist';

  INSERT INTO public.psychologist_profiles(institution_id, user_id, staff_id, qualification, designation, account_status)
  VALUES (p_institution, p_user, p_staff, p_qualification, p_designation, coalesce(p_account_status, 'active'))
  ON CONFLICT (institution_id, staff_id) DO UPDATE
    SET user_id = COALESCE(excluded.user_id, public.psychologist_profiles.user_id),
        qualification = excluded.qualification,
        designation = excluded.designation,
        account_status = excluded.account_status
  RETURNING id INTO v_psych_id;

  RETURN v_psych_id;
END $$;
REVOKE ALL ON FUNCTION public.link_invited_psychologist(uuid, uuid, uuid, text, text, text, text, boolean) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.link_invited_psychologist(uuid, uuid, uuid, text, text, text, text, boolean) TO service_role;

-- 7. Strict Deny-by-Default RLS Policies for All Psychology Tables
-- psychologist_profiles: Admin manages, Psychologist reads own
GRANT SELECT, INSERT, UPDATE ON public.psychologist_profiles TO authenticated;
DROP POLICY IF EXISTS read_psychologist_profiles ON public.psychologist_profiles;
CREATE POLICY read_psychologist_profiles ON public.psychologist_profiles FOR SELECT TO authenticated
  USING (institution_id = (SELECT public.actor_institution()) AND ((SELECT public.actor_admin()) OR user_id = auth.uid()));
DROP POLICY IF EXISTS insert_psychologist_profiles ON public.psychologist_profiles;
CREATE POLICY insert_psychologist_profiles ON public.psychologist_profiles FOR INSERT TO authenticated
  WITH CHECK (institution_id = (SELECT public.actor_institution()) AND (SELECT public.actor_admin()));
DROP POLICY IF EXISTS update_psychologist_profiles ON public.psychologist_profiles;
CREATE POLICY update_psychologist_profiles ON public.psychologist_profiles FOR UPDATE TO authenticated
  USING (institution_id = (SELECT public.actor_institution()) AND (SELECT public.actor_admin()))
  WITH CHECK (institution_id = (SELECT public.actor_institution()) AND (SELECT public.actor_admin()));

-- psychologist_scope_assignments & psychologist_student_assignments: Admin manages, Psychologist views own
GRANT SELECT, INSERT, UPDATE, DELETE ON public.psychologist_scope_assignments TO authenticated;
DROP POLICY IF EXISTS read_psych_scopes ON public.psychologist_scope_assignments;
CREATE POLICY read_psych_scopes ON public.psychologist_scope_assignments FOR SELECT TO authenticated
  USING (institution_id = (SELECT public.actor_institution()) AND ((SELECT public.actor_admin()) OR psychologist_id = (SELECT public.actor_psychologist_id())));
DROP POLICY IF EXISTS write_psych_scopes ON public.psychologist_scope_assignments;
CREATE POLICY write_psych_scopes ON public.psychologist_scope_assignments FOR ALL TO authenticated
  USING (institution_id = (SELECT public.actor_institution()) AND (SELECT public.actor_admin()))
  WITH CHECK (institution_id = (SELECT public.actor_institution()) AND (SELECT public.actor_admin()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.psychologist_student_assignments TO authenticated;
DROP POLICY IF EXISTS read_psych_student_assignments ON public.psychologist_student_assignments;
CREATE POLICY read_psych_student_assignments ON public.psychologist_student_assignments FOR SELECT TO authenticated
  USING (institution_id = (SELECT public.actor_institution()) AND ((SELECT public.actor_admin()) OR psychologist_id = (SELECT public.actor_psychologist_id())));
DROP POLICY IF EXISTS write_psych_student_assignments ON public.psychologist_student_assignments;
CREATE POLICY write_psych_student_assignments ON public.psychologist_student_assignments FOR ALL TO authenticated
  USING (institution_id = (SELECT public.actor_institution()) AND (SELECT public.actor_admin()))
  WITH CHECK (institution_id = (SELECT public.actor_institution()) AND (SELECT public.actor_admin()));

-- Confidential Psychological Tables: ONLY the owning active Psychologist for assigned students!
-- ZERO access for Admin or Teaching Staff.
GRANT SELECT, INSERT, UPDATE ON public.psychology_assessments TO authenticated;
DROP POLICY IF EXISTS psych_own_assessments ON public.psychology_assessments;
CREATE POLICY psych_own_assessments ON public.psychology_assessments FOR ALL TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  )
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  );

GRANT SELECT, INSERT, UPDATE ON public.psychology_assessment_sections TO authenticated;
DROP POLICY IF EXISTS psych_own_sections ON public.psychology_assessment_sections;
CREATE POLICY psych_own_sections ON public.psychology_assessment_sections FOR ALL TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND EXISTS (
      SELECT 1 FROM public.psychology_assessments a
      WHERE a.id = psychology_assessment_sections.assessment_id
        AND a.institution_id = psychology_assessment_sections.institution_id
        AND a.psychologist_id = (SELECT public.actor_psychologist_id())
        AND public.is_psychologist_assigned_student(a.student_id)
    )
  )
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND EXISTS (
      SELECT 1 FROM public.psychology_assessments a
      WHERE a.id = psychology_assessment_sections.assessment_id
        AND a.institution_id = psychology_assessment_sections.institution_id
        AND a.psychologist_id = (SELECT public.actor_psychologist_id())
        AND public.is_psychologist_assigned_student(a.student_id)
    )
  );

GRANT SELECT, INSERT, UPDATE ON public.psychology_monthly_ratings TO authenticated;
DROP POLICY IF EXISTS psych_own_ratings ON public.psychology_monthly_ratings;
CREATE POLICY psych_own_ratings ON public.psychology_monthly_ratings FOR ALL TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND EXISTS (
      SELECT 1 FROM public.psychology_assessments a
      WHERE a.id = psychology_monthly_ratings.assessment_id
        AND a.institution_id = psychology_monthly_ratings.institution_id
        AND a.psychologist_id = (SELECT public.actor_psychologist_id())
        AND public.is_psychologist_assigned_student(a.student_id)
    )
  )
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND EXISTS (
      SELECT 1 FROM public.psychology_assessments a
      WHERE a.id = psychology_monthly_ratings.assessment_id
        AND a.institution_id = psychology_monthly_ratings.institution_id
        AND a.psychologist_id = (SELECT public.actor_psychologist_id())
        AND public.is_psychologist_assigned_student(a.student_id)
    )
  );

-- Historical Stress Assessments: INSERT and SELECT only (never overwrite previous stress records!)
GRANT SELECT, INSERT ON public.student_stress_assessments TO authenticated;
DROP POLICY IF EXISTS psych_read_stress ON public.student_stress_assessments;
CREATE POLICY psych_read_stress ON public.student_stress_assessments FOR SELECT TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  );
DROP POLICY IF EXISTS psych_insert_stress ON public.student_stress_assessments;
CREATE POLICY psych_insert_stress ON public.student_stress_assessments FOR INSERT TO authenticated
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  );

GRANT SELECT, INSERT, UPDATE ON public.psychology_followups TO authenticated;
DROP POLICY IF EXISTS psych_own_followups ON public.psychology_followups;
CREATE POLICY psych_own_followups ON public.psychology_followups FOR ALL TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  )
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  );

GRANT SELECT, INSERT, UPDATE ON public.psychology_guidance_reports TO authenticated;
DROP POLICY IF EXISTS psych_own_guidance ON public.psychology_guidance_reports;
CREATE POLICY psych_own_guidance ON public.psychology_guidance_reports FOR ALL TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  )
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  );

GRANT SELECT, INSERT, UPDATE ON public.psychology_report_shares TO authenticated;
DROP POLICY IF EXISTS psych_own_shares ON public.psychology_report_shares;
CREATE POLICY psych_own_shares ON public.psychology_report_shares FOR ALL TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  )
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
  );

GRANT SELECT, INSERT ON public.psychology_audit_logs TO authenticated;
DROP POLICY IF EXISTS psych_read_audit ON public.psychology_audit_logs;
CREATE POLICY psych_read_audit ON public.psychology_audit_logs FOR SELECT TO authenticated
  USING (
    institution_id = (SELECT public.actor_institution())
    AND (SELECT public.actor_psychologist())
    AND actor_user_id = auth.uid()
  );
DROP POLICY IF EXISTS psych_insert_audit ON public.psychology_audit_logs;
CREATE POLICY psych_insert_audit ON public.psychology_audit_logs FOR INSERT TO authenticated
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND (SELECT public.actor_psychologist())
    AND actor_user_id = auth.uid()
  );

-- 8. Scoped Recipient Read RPCs (Field-filtered & Revocation-safe)
-- Enforces active share, institution isolation, staff-to-student authorization, and field masking!
CREATE OR REPLACE FUNCTION public.read_shared_guidance_reports(p_student_id uuid DEFAULT NULL)
RETURNS TABLE(
  id uuid,
  student_id uuid,
  psychologist_id uuid,
  psychologist_name text,
  psychologist_designation text,
  report_title text,
  report_date date,
  next_review_date date,
  status text,
  shared_at timestamptz,
  updated_at timestamptz,
  recipient_type text,
  approved_fields jsonb,
  approved_content jsonb,
  shared_stress_level smallint,
  share_stress_trend boolean,
  share_with_student boolean,
  student_approved_content jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT DISTINCT ON (gr.id)
    gr.id,
    gr.student_id,
    gr.psychologist_id,
    stf.name AS psychologist_name,
    pp.designation AS psychologist_designation,
    gr.report_title,
    gr.report_date,
    gr.next_review_date,
    gr.status,
    prs.shared_at,
    gr.updated_at,
    prs.recipient_type,
    prs.approved_fields,
    jsonb_strip_nulls(jsonb_build_object(
      'guidance_summary', CASE WHEN coalesce((prs.approved_fields->>'include_guidance_summary')::boolean, true) THEN gr.approved_report_content->'guidance_summary' ELSE NULL END,
      'selected_sections', CASE WHEN jsonb_typeof(prs.approved_fields->'section_keys') = 'array' THEN gr.approved_report_content->'selected_sections' ELSE gr.approved_report_content->'selected_sections' END,
      'selected_observations', CASE WHEN coalesce((prs.approved_fields->>'include_observations')::boolean, true) THEN gr.approved_report_content->'selected_observations' ELSE NULL END,
      'manual_notes', CASE WHEN coalesce((prs.approved_fields->>'include_manual_notes')::boolean, false) THEN gr.approved_report_content->'manual_notes' ELSE NULL END,
      'monthly_ratings', CASE WHEN coalesce((prs.approved_fields->>'include_monthly_ratings')::boolean, false) THEN gr.approved_report_content->'monthly_ratings' ELSE NULL END,
      'recommended_academic_support', CASE WHEN coalesce((prs.approved_fields->>'include_academic_support')::boolean, true) THEN gr.approved_report_content->'recommended_academic_support' ELSE NULL END,
      'recommended_emotional_support', CASE WHEN coalesce((prs.approved_fields->>'include_emotional_support')::boolean, true) THEN gr.approved_report_content->'recommended_emotional_support' ELSE NULL END,
      'recommended_classroom_adjustments', CASE WHEN coalesce((prs.approved_fields->>'include_classroom_adjustments')::boolean, true) THEN gr.approved_report_content->'recommended_classroom_adjustments' ELSE NULL END,
      'teacher_action_points', CASE WHEN coalesce((prs.approved_fields->>'include_teacher_actions')::boolean, true) THEN gr.approved_report_content->'teacher_action_points' ELSE NULL END,
      'followup_instructions', CASE WHEN coalesce((prs.approved_fields->>'include_followup_instructions')::boolean, true) THEN gr.approved_report_content->'followup_instructions' ELSE NULL END
    )) AS approved_content,
    CASE
      WHEN gr.share_stress_level AND coalesce((prs.approved_fields->>'include_stress_level')::boolean, false) THEN gr.shared_stress_level
      ELSE NULL
    END AS shared_stress_level,
    (gr.share_stress_trend AND coalesce((prs.approved_fields->>'include_stress_trend')::boolean, false)) AS share_stress_trend,
    (gr.share_with_student AND (prs.recipient_type = 'student' OR coalesce((prs.approved_fields->>'share_with_student')::boolean, false))) AS share_with_student,
    CASE
      WHEN gr.share_with_student AND coalesce((prs.approved_fields->>'share_with_student')::boolean, false) THEN gr.student_approved_content
      ELSE NULL
    END AS student_approved_content
  FROM public.psychology_guidance_reports gr
  JOIN public.psychology_report_shares prs
    ON prs.resource_id = gr.id
   AND prs.resource_type = 'guidance_report'
   AND prs.institution_id = gr.institution_id
  JOIN public.psychologist_profiles pp ON pp.id = gr.psychologist_id
  JOIN public.staff stf ON stf.id = pp.staff_id
  WHERE gr.institution_id = public.actor_institution()
    AND (p_student_id IS NULL OR gr.student_id = p_student_id)
    AND gr.status IN ('published', 'updated')
    AND prs.is_active
    AND prs.revoked_at IS NULL
    AND prs.recipient_type <> 'psychologist_only'
    AND (
      (
        public.actor_admin()
        AND prs.recipient_type IN ('admin', 'admin_and_staff')
      )
      OR (
        public.actor_role() = 'staff'
        AND public.staff_can_view_student(gr.student_id)
        AND (
          prs.recipient_type IN ('staff', 'admin_and_staff')
          OR (prs.recipient_type = 'specific_staff' AND (prs.recipient_staff_id = public.actor_staff() OR prs.recipient_user_id = auth.uid()))
        )
      )
    )
  ORDER BY gr.id, prs.shared_at DESC;
$$;
REVOKE ALL ON FUNCTION public.read_shared_guidance_reports(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.read_shared_guidance_reports(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.read_shared_student_stress(p_student_id uuid)
RETURNS TABLE(
  has_shared_stress boolean,
  stress_level smallint,
  assessment_date date,
  updated_at timestamptz,
  guidance_summary text,
  trend jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_inst uuid := public.actor_institution();
  v_role text := public.actor_role();
  v_share public.psychology_report_shares;
  v_stress public.student_stress_assessments;
  v_guidance public.psychology_guidance_reports;
  v_trend jsonb := NULL;
  v_include_trend boolean := false;
  v_include_guidance boolean := false;
BEGIN
  IF v_inst IS NULL OR p_student_id IS NULL THEN
    RETURN;
  END IF;

  IF v_role = 'staff' AND NOT public.staff_can_view_student(p_student_id) THEN
    RETURN QUERY SELECT false, NULL::smallint, NULL::date, NULL::timestamptz, NULL::text, NULL::jsonb;
    RETURN;
  END IF;

  IF v_role NOT IN ('admin', 'staff') THEN
    RETURN QUERY SELECT false, NULL::smallint, NULL::date, NULL::timestamptz, NULL::text, NULL::jsonb;
    RETURN;
  END IF;

  -- Check direct stress_assessment share first, then guidance_report with share_stress_level
  SELECT * INTO v_share
  FROM public.psychology_report_shares prs
  WHERE prs.institution_id = v_inst
    AND prs.student_id = p_student_id
    AND prs.is_active
    AND prs.revoked_at IS NULL
    AND prs.recipient_type <> 'psychologist_only'
    AND (
      (v_role = 'admin' AND prs.recipient_type IN ('admin', 'admin_and_staff'))
      OR (
        v_role = 'staff'
        AND (
          prs.recipient_type IN ('staff', 'admin_and_staff')
          OR (prs.recipient_type = 'specific_staff' AND (prs.recipient_staff_id = public.actor_staff() OR prs.recipient_user_id = auth.uid()))
        )
      )
    )
    AND (
      prs.resource_type = 'stress_assessment'
      OR (prs.resource_type = 'guidance_report' AND coalesce((prs.approved_fields->>'include_stress_level')::boolean, false))
    )
  ORDER BY prs.shared_at DESC
  LIMIT 1;

  IF v_share.id IS NULL THEN
    RETURN QUERY SELECT false, NULL::smallint, NULL::date, NULL::timestamptz, NULL::text, NULL::jsonb;
    RETURN;
  END IF;

  IF v_share.resource_type = 'stress_assessment' THEN
    SELECT * INTO v_stress
    FROM public.student_stress_assessments ssa
    WHERE ssa.id = v_share.resource_id
      AND ssa.institution_id = v_inst
      AND ssa.student_id = p_student_id;

    IF v_stress.id IS NULL OR v_stress.stress_level IS NULL THEN
      RETURN QUERY SELECT false, NULL::smallint, NULL::date, NULL::timestamptz, NULL::text, NULL::jsonb;
      RETURN;
    END IF;

    v_include_trend := coalesce((v_share.approved_fields->>'include_stress_trend')::boolean, false);
    IF v_include_trend THEN
      SELECT jsonb_agg(jsonb_build_object('assessment_date', x.assessment_date, 'stress_level', x.stress_level) ORDER BY x.assessment_date ASC, x.created_at ASC)
      INTO v_trend
      FROM (
        SELECT ssa.assessment_date, ssa.stress_level, ssa.created_at
        FROM public.student_stress_assessments ssa
        WHERE ssa.institution_id = v_inst
          AND ssa.student_id = p_student_id
          AND ssa.stress_level IS NOT NULL
          AND ssa.created_at <= v_stress.created_at
        ORDER BY ssa.assessment_date DESC, ssa.created_at DESC
        LIMIT 12
      ) x;
    END IF;

    RETURN QUERY SELECT true, v_stress.stress_level, v_stress.assessment_date, v_share.updated_at, NULL::text, v_trend;
    RETURN;
  END IF;

  -- Guidance report stress share
  SELECT * INTO v_guidance
  FROM public.psychology_guidance_reports gr
  WHERE gr.id = v_share.resource_id
    AND gr.institution_id = v_inst
    AND gr.student_id = p_student_id
    AND gr.status IN ('published', 'updated')
    AND gr.share_stress_level;

  IF v_guidance.id IS NULL OR v_guidance.shared_stress_level IS NULL THEN
    RETURN QUERY SELECT false, NULL::smallint, NULL::date, NULL::timestamptz, NULL::text, NULL::jsonb;
    RETURN;
  END IF;

  v_include_guidance := coalesce((v_share.approved_fields->>'include_guidance_summary')::boolean, true);
  v_include_trend := v_guidance.share_stress_trend AND coalesce((v_share.approved_fields->>'include_stress_trend')::boolean, false);

  IF v_include_trend THEN
    SELECT jsonb_agg(jsonb_build_object('assessment_date', x.assessment_date, 'stress_level', x.stress_level) ORDER BY x.assessment_date ASC, x.created_at ASC)
    INTO v_trend
    FROM (
      SELECT ssa.assessment_date, ssa.stress_level, ssa.created_at
      FROM public.student_stress_assessments ssa
      WHERE ssa.institution_id = v_inst
        AND ssa.student_id = p_student_id
        AND ssa.stress_level IS NOT NULL
      ORDER BY ssa.assessment_date DESC, ssa.created_at DESC
      LIMIT 12
    ) x;
  END IF;

  RETURN QUERY SELECT
    true,
    v_guidance.shared_stress_level,
    v_guidance.report_date,
    v_guidance.updated_at,
    CASE WHEN v_include_guidance THEN v_guidance.approved_report_content->>'guidance_summary' ELSE NULL END,
    v_trend;
END $$;
REVOKE ALL ON FUNCTION public.read_shared_student_stress(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.read_shared_student_stress(uuid) TO authenticated;

-- Separate Student-Approved Guidance RPC (requires explicit share_with_student approval, never leaked via admin/staff share)
CREATE OR REPLACE FUNCTION public.read_student_approved_guidance(p_student_id uuid)
RETURNS TABLE(
  id uuid,
  student_id uuid,
  report_title text,
  report_date date,
  next_review_date date,
  psychologist_name text,
  psychologist_designation text,
  student_approved_content jsonb,
  shared_stress_level smallint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    gr.id,
    gr.student_id,
    gr.report_title,
    gr.report_date,
    gr.next_review_date,
    stf.name AS psychologist_name,
    pp.designation AS psychologist_designation,
    gr.student_approved_content,
    CASE
      WHEN EXISTS (
        SELECT 1 FROM public.psychology_report_shares s
        WHERE s.resource_id = gr.id
          AND s.resource_type = 'guidance_report'
          AND s.recipient_type = 'student'
          AND s.is_active
          AND s.revoked_at IS NULL
          AND coalesce((s.approved_fields->>'include_stress_level')::boolean, false)
      ) AND gr.share_stress_level THEN gr.shared_stress_level
      ELSE NULL
    END AS shared_stress_level
  FROM public.psychology_guidance_reports gr
  JOIN public.psychologist_profiles pp ON pp.id = gr.psychologist_id
  JOIN public.staff stf ON stf.id = pp.staff_id
  WHERE gr.institution_id = public.actor_institution()
    AND gr.student_id = p_student_id
    AND gr.status IN ('published', 'updated')
    AND gr.share_with_student = true
    AND (
      public.actor_admin()
      OR public.actor_psychologist_id() = gr.psychologist_id
      OR public.staff_can_view_student(gr.student_id)
    )
    AND EXISTS (
      SELECT 1 FROM public.psychology_report_shares prs
      WHERE prs.resource_id = gr.id
        AND prs.resource_type = 'guidance_report'
        AND prs.recipient_type = 'student'
        AND prs.is_active
        AND prs.revoked_at IS NULL
    )
  ORDER BY gr.report_date DESC, gr.updated_at DESC;
$$;
REVOKE ALL ON FUNCTION public.read_student_approved_guidance(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.read_student_approved_guidance(uuid) TO authenticated;

-- 9. Automatic non-confidential audit trail trigger for psychology records
CREATE OR REPLACE FUNCTION public.write_psychology_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.psychology_audit_logs(institution_id, actor_user_id, resource_type, resource_id, action, event_metadata)
  VALUES (
    new.institution_id,
    auth.uid(),
    tg_table_name,
    new.id,
    lower(tg_op),
    jsonb_strip_nulls(jsonb_build_object(
      'status', to_jsonb(new)->'status',
      'recipient_type', to_jsonb(new)->'recipient_type',
      'is_active', to_jsonb(new)->'is_active',
      'revoked_at', to_jsonb(new)->'revoked_at'
    ))
  );
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.write_psychology_audit() FROM public;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'psychology_assessments',
    'student_stress_assessments',
    'psychology_guidance_reports',
    'psychology_report_shares',
    'psychology_followups'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS psych_audit_row ON public.%I', t);
    EXECUTE format('CREATE TRIGGER psych_audit_row AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.write_psychology_audit()', t);
  END LOOP;
END $$;

-- 10. Explicitly block AI agent DB role (scm_service) from accessing ANY confidential psychology table
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'scm_service') THEN
    REVOKE ALL ON
      public.psychologist_profiles,
      public.psychologist_scope_assignments,
      public.psychologist_student_assignments,
      public.psychology_assessments,
      public.psychology_assessment_sections,
      public.psychology_monthly_ratings,
      public.student_stress_assessments,
      public.psychology_guidance_reports,
      public.psychology_report_shares,
      public.psychology_followups,
      public.psychology_audit_logs
    FROM scm_service;
  END IF;
END $$;

GRANT ALL ON
  public.psychologist_profiles,
  public.psychologist_scope_assignments,
  public.psychologist_student_assignments,
  public.psychology_assessments,
  public.psychology_assessment_sections,
  public.psychology_monthly_ratings,
  public.student_stress_assessments,
  public.psychology_guidance_reports,
  public.psychology_report_shares,
  public.psychology_followups,
  public.psychology_audit_logs
TO service_role;

COMMIT;

-- =============================================================================
-- Migration: 202612010001_section_level_permissions.sql
-- =============================================================================
BEGIN;

ALTER TABLE public.psychology_guidance_reports
  ADD COLUMN IF NOT EXISTS section_permissions jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(section_permissions) = 'object');

-- Save the private snapshot and replace its grants in the same transaction.
-- The report row serializes updates and RLS applies to both tables.
CREATE OR REPLACE FUNCTION public.save_psychology_guidance(p_report jsonb, p_shares jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_report public.psychology_guidance_reports := jsonb_populate_record(NULL::public.psychology_guidance_reports, p_report);
  v_institution uuid := public.actor_institution();
  v_psychologist uuid := public.actor_psychologist_id();
BEGIN
  IF v_psychologist IS NULL OR NOT public.is_psychologist_assigned_student(v_report.student_id) THEN
    RAISE EXCEPTION 'Student is not assigned to your caseload.' USING ERRCODE = '42501';
  END IF;

  IF v_report.assessment_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.psychology_assessments a
    WHERE a.id = v_report.assessment_id AND a.student_id = v_report.student_id
  ) THEN
    RAISE EXCEPTION 'Assessment is unavailable for this student.' USING ERRCODE = '42501';
  END IF;

  IF v_report.stress_assessment_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.student_stress_assessments s
    WHERE s.id = v_report.stress_assessment_id AND s.student_id = v_report.student_id
  ) THEN
    RAISE EXCEPTION 'Stress assessment is unavailable for this student.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.psychology_guidance_reports AS gr (
    id, institution_id, psychologist_id, student_id, assessment_id, stress_assessment_id,
    report_title, report_date, next_review_date, status, approved_report_content, section_permissions,
    student_approved_content, shared_stress_level, share_stress_level, share_stress_trend, share_with_student
  ) VALUES (
    v_report.id, v_institution, v_psychologist, v_report.student_id, v_report.assessment_id, v_report.stress_assessment_id,
    v_report.report_title, v_report.report_date, v_report.next_review_date, v_report.status,
    v_report.approved_report_content, v_report.section_permissions, v_report.student_approved_content,
    v_report.shared_stress_level, v_report.share_stress_level, v_report.share_stress_trend, v_report.share_with_student
  )
  ON CONFLICT (id) DO UPDATE SET
    assessment_id = EXCLUDED.assessment_id,
    stress_assessment_id = EXCLUDED.stress_assessment_id,
    report_title = EXCLUDED.report_title,
    report_date = EXCLUDED.report_date,
    next_review_date = EXCLUDED.next_review_date,
    status = EXCLUDED.status,
    approved_report_content = EXCLUDED.approved_report_content,
    section_permissions = EXCLUDED.section_permissions,
    student_approved_content = EXCLUDED.student_approved_content,
    shared_stress_level = EXCLUDED.shared_stress_level,
    share_stress_level = EXCLUDED.share_stress_level,
    share_stress_trend = EXCLUDED.share_stress_trend,
    share_with_student = EXCLUDED.share_with_student
  WHERE gr.student_id = EXCLUDED.student_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Create a new guidance report for a different student.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.psychology_report_shares
  SET is_active = false, revoked_at = now()
  WHERE institution_id = v_institution AND psychologist_id = v_psychologist
    AND resource_type = 'guidance_report' AND resource_id = v_report.id AND is_active;

  IF v_report.status IN ('published', 'updated') THEN
    INSERT INTO public.psychology_report_shares (
      institution_id, psychologist_id, student_id, resource_type, resource_id,
      recipient_type, recipient_staff_id, approved_fields
    )
    SELECT v_institution, v_psychologist, v_report.student_id, 'guidance_report', v_report.id,
      s.recipient_type, s.recipient_staff_id, s.approved_fields
    FROM jsonb_to_recordset(p_shares) AS s(recipient_type text, recipient_staff_id uuid, approved_fields jsonb);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.save_psychology_guidance(jsonb, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_psychology_guidance(jsonb, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.revoke_psychology_guidance(p_report_id uuid, p_share_id uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.psychology_guidance_reports gr WHERE gr.id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Guidance report is unavailable.' USING ERRCODE = '42501';
  END IF;

  IF p_share_id IS NULL THEN
    UPDATE public.psychology_guidance_reports
    SET status = 'access_revoked', share_with_student = false, section_permissions = '{}'::jsonb
    WHERE id = p_report_id;
  END IF;

  UPDATE public.psychology_report_shares
  SET is_active = false, revoked_at = now()
  WHERE resource_type = 'guidance_report' AND resource_id = p_report_id AND is_active
    AND (p_share_id IS NULL OR id = p_share_id);
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_psychology_guidance(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.revoke_psychology_guidance(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.read_shared_guidance_reports(p_student_id uuid DEFAULT NULL)
RETURNS TABLE(
  id uuid,
  student_id uuid,
  psychologist_id uuid,
  psychologist_name text,
  psychologist_designation text,
  report_title text,
  report_date date,
  next_review_date date,
  status text,
  shared_at timestamptz,
  updated_at timestamptz,
  recipient_type text,
  approved_fields jsonb,
  approved_content jsonb,
  shared_stress_level smallint,
  share_stress_trend boolean,
  share_with_student boolean,
  student_approved_content jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH matching_shares AS (
    SELECT prs.*
    FROM public.psychology_report_shares prs
    WHERE prs.institution_id = public.actor_institution()
      AND (p_student_id IS NULL OR prs.student_id = p_student_id)
      AND prs.resource_type = 'guidance_report'
      AND prs.is_active AND prs.revoked_at IS NULL
      AND (
        (public.actor_admin() AND prs.recipient_type IN ('admin', 'admin_and_staff'))
        OR (
          public.actor_role() = 'staff'
          AND public.staff_can_view_student(prs.student_id)
          AND (
            prs.recipient_type IN ('staff', 'admin_and_staff')
            OR (prs.recipient_type = 'specific_staff'
              AND (prs.recipient_staff_id = public.actor_staff() OR prs.recipient_user_id = auth.uid()))
          )
        )
      )
  )
  SELECT
    gr.id,
    gr.student_id,
    gr.psychologist_id,
    stf.name,
    pp.designation,
    gr.report_title,
    gr.report_date,
    CASE WHEN written.fields IS NOT NULL AND written.fields->'include_followup_instructions' IS DISTINCT FROM 'false'::jsonb THEN gr.next_review_date END,
    gr.status,
    latest.shared_at,
    gr.updated_at,
    latest.recipient_type,
    jsonb_build_object('section_keys', sections.keys),
    sections.content || coalesce(written.content, '{}'::jsonb),
    CASE WHEN gr.share_stress_level AND written.fields->'include_stress_level' = 'true'::jsonb THEN gr.shared_stress_level END,
    gr.share_stress_trend AND coalesce(written.fields->'include_stress_trend' = 'true'::jsonb, false),
    false,
    NULL::jsonb
  FROM public.psychology_guidance_reports gr
  JOIN public.psychologist_profiles pp ON pp.id = gr.psychologist_id
  JOIN public.staff stf ON stf.id = pp.staff_id
  CROSS JOIN LATERAL (
    SELECT ms.recipient_type, ms.shared_at
    FROM matching_shares ms
    WHERE ms.resource_id = gr.id AND ms.student_id = gr.student_id AND ms.psychologist_id = gr.psychologist_id
    ORDER BY ms.shared_at DESC, ms.id
    LIMIT 1
  ) latest
  LEFT JOIN LATERAL (
    SELECT ms.approved_fields AS fields, jsonb_strip_nulls(jsonb_build_object(
      'guidance_summary', CASE WHEN ms.approved_fields->'include_guidance_summary' IS DISTINCT FROM 'false'::jsonb THEN gr.approved_report_content->'guidance_summary' END,
      'recommended_academic_support', CASE WHEN ms.approved_fields->'include_academic_support' IS DISTINCT FROM 'false'::jsonb THEN gr.approved_report_content->'recommended_academic_support' END,
      'recommended_emotional_support', CASE WHEN ms.approved_fields->'include_emotional_support' IS DISTINCT FROM 'false'::jsonb THEN gr.approved_report_content->'recommended_emotional_support' END,
      'recommended_classroom_adjustments', CASE WHEN ms.approved_fields->'include_classroom_adjustments' IS DISTINCT FROM 'false'::jsonb THEN gr.approved_report_content->'recommended_classroom_adjustments' END,
      'teacher_action_points', CASE WHEN ms.approved_fields->'include_teacher_actions' IS DISTINCT FROM 'false'::jsonb THEN gr.approved_report_content->'teacher_action_points' END,
      'followup_instructions', CASE WHEN ms.approved_fields->'include_followup_instructions' IS DISTINCT FROM 'false'::jsonb THEN gr.approved_report_content->'followup_instructions' END
    )) AS content
    FROM matching_shares ms
    WHERE ms.resource_id = gr.id AND ms.student_id = gr.student_id AND ms.psychologist_id = gr.psychologist_id
      AND ms.approved_fields->'guidance_content' IS DISTINCT FROM 'false'::jsonb
    ORDER BY ms.shared_at DESC, ms.id
    LIMIT 1
  ) written ON true
  CROSS JOIN LATERAL (
    SELECT
      coalesce(jsonb_agg(p.key ORDER BY p.key), '[]'::jsonb) AS keys,
      jsonb_build_object(
        'selected_sections', coalesce(jsonb_agg(p.key ORDER BY p.key), '[]'::jsonb),
        'selected_observations', coalesce(jsonb_object_agg(p.key, gr.approved_report_content->'selected_observations'->p.key)
          FILTER (WHERE p.value->'include_observations' = 'true'::jsonb AND gr.approved_report_content->'selected_observations'->p.key IS NOT NULL), '{}'::jsonb),
        'manual_notes', coalesce(jsonb_object_agg(p.key, gr.approved_report_content->'manual_notes'->p.key)
          FILTER (WHERE p.value->'include_notes' = 'true'::jsonb AND gr.approved_report_content->'manual_notes'->p.key IS NOT NULL), '{}'::jsonb),
        'monthly_ratings', CASE
          WHEN bool_or(p.key = 'monthly_assessment' AND p.value->'include_observations' = 'true'::jsonb)
          THEN coalesce(gr.approved_report_content->'monthly_ratings', '{}'::jsonb)
          ELSE '{}'::jsonb
        END
      ) AS content
    FROM jsonb_each(gr.section_permissions) p
    WHERE EXISTS (
      SELECT 1 FROM matching_shares ms
      WHERE ms.resource_id = gr.id AND ms.student_id = gr.student_id AND ms.psychologist_id = gr.psychologist_id
        AND ms.recipient_type = p.value->>'audience'
        AND ms.approved_fields->'section_keys' ? p.key
        AND (ms.recipient_type <> 'specific_staff' OR p.value->'staff_ids' ? ms.recipient_staff_id::text)
    )
  ) sections
  WHERE gr.institution_id = public.actor_institution()
    AND (p_student_id IS NULL OR gr.student_id = p_student_id)
    AND gr.status IN ('published', 'updated')
    AND (sections.keys <> '[]'::jsonb OR written.fields IS NOT NULL)
  ORDER BY gr.report_date DESC, gr.updated_at DESC, gr.id;
$$;

REVOKE ALL ON FUNCTION public.read_shared_guidance_reports(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.read_shared_guidance_reports(uuid) TO authenticated;

COMMIT;

-- =============================================================================
-- Migration: 202612010002_guidance_share_integrity.sql
-- =============================================================================
BEGIN;

-- Only the psychologist who owns the resource can grant access to it.
ALTER POLICY psych_own_shares ON public.psychology_report_shares
  WITH CHECK (
    institution_id = (SELECT public.actor_institution())
    AND psychologist_id = (SELECT public.actor_psychologist_id())
    AND public.is_psychologist_assigned_student(student_id)
    AND (
      NOT is_active
      OR CASE resource_type
        WHEN 'guidance_report' THEN EXISTS (
          SELECT 1 FROM public.psychology_guidance_reports gr
          WHERE (gr.id, gr.institution_id, gr.psychologist_id, gr.student_id) =
            (resource_id, psychology_report_shares.institution_id, psychology_report_shares.psychologist_id, psychology_report_shares.student_id)
        )
        WHEN 'stress_assessment' THEN EXISTS (
          SELECT 1 FROM public.student_stress_assessments s
          WHERE (s.id, s.institution_id, s.psychologist_id, s.student_id) =
            (resource_id, psychology_report_shares.institution_id, psychology_report_shares.psychologist_id, psychology_report_shares.student_id)
        )
        WHEN 'assessment_section' THEN EXISTS (
          SELECT 1 FROM public.psychology_assessment_sections sec
          JOIN public.psychology_assessments a ON a.id = sec.assessment_id AND a.institution_id = sec.institution_id
          WHERE (sec.id, a.institution_id, a.psychologist_id, a.student_id) =
            (resource_id, psychology_report_shares.institution_id, psychology_report_shares.psychologist_id, psychology_report_shares.student_id)
        )
        ELSE false
      END
    )
  );

CREATE OR REPLACE FUNCTION public.read_shared_student_stress(p_student_id uuid)
RETURNS TABLE(
  has_shared_stress boolean,
  stress_level smallint,
  assessment_date date,
  updated_at timestamptz,
  guidance_summary text,
  trend jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_inst uuid := public.actor_institution();
  v_role text := public.actor_role();
  v_shared record;
  v_trend jsonb;
BEGIN
  IF v_inst IS NULL OR p_student_id IS NULL THEN
    RETURN;
  END IF;

  SELECT
    coalesce(s.stress_level, gr.shared_stress_level) AS stress_level,
    coalesce(s.assessment_date, gr.report_date) AS assessment_date,
    coalesce(gr.updated_at, prs.updated_at) AS updated_at,
    CASE WHEN prs.approved_fields->'include_guidance_summary' IS DISTINCT FROM 'false'::jsonb
      THEN gr.approved_report_content->>'guidance_summary' END AS guidance_summary,
    prs.approved_fields->'include_stress_trend' = 'true'::jsonb
      AND (gr.id IS NULL OR gr.share_stress_trend) AS include_trend,
    prs.psychologist_id,
    coalesce(s.assessment_date, snapshot.assessment_date, gr.report_date) AS trend_through_date,
    least(prs.shared_at, coalesce(s.created_at, snapshot.created_at, prs.shared_at)) AS trend_through_time
  INTO v_shared
  FROM public.psychology_report_shares prs
  LEFT JOIN public.student_stress_assessments s
    ON prs.resource_type = 'stress_assessment'
    AND (s.id, s.institution_id, s.psychologist_id, s.student_id) =
      (prs.resource_id, prs.institution_id, prs.psychologist_id, prs.student_id)
    AND s.stress_level IS NOT NULL
  LEFT JOIN public.psychology_guidance_reports gr
    ON prs.resource_type = 'guidance_report'
    AND (gr.id, gr.institution_id, gr.psychologist_id, gr.student_id) =
      (prs.resource_id, prs.institution_id, prs.psychologist_id, prs.student_id)
    AND gr.status IN ('published', 'updated') AND gr.share_stress_level
    AND gr.shared_stress_level IS NOT NULL
    AND prs.approved_fields->'guidance_content' IS DISTINCT FROM 'false'::jsonb
    AND prs.approved_fields->'include_stress_level' = 'true'::jsonb
  LEFT JOIN public.student_stress_assessments snapshot
    ON (snapshot.id, snapshot.institution_id, snapshot.psychologist_id, snapshot.student_id) =
      (gr.stress_assessment_id, gr.institution_id, gr.psychologist_id, gr.student_id)
  WHERE prs.institution_id = v_inst AND prs.student_id = p_student_id
    AND prs.is_active AND prs.revoked_at IS NULL
    AND (s.id IS NOT NULL OR gr.id IS NOT NULL)
    AND (
      (v_role = 'admin' AND prs.recipient_type IN ('admin', 'admin_and_staff'))
      OR (
        v_role = 'staff' AND public.staff_can_view_student(p_student_id)
        AND (
          prs.recipient_type IN ('staff', 'admin_and_staff')
          OR (prs.recipient_type = 'specific_staff'
            AND (prs.recipient_staff_id = public.actor_staff() OR prs.recipient_user_id = auth.uid()))
        )
      )
    )
  ORDER BY prs.shared_at DESC, prs.id DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, NULL::smallint, NULL::date, NULL::timestamptz, NULL::text, NULL::jsonb;
    RETURN;
  END IF;

  IF v_shared.include_trend THEN
    SELECT jsonb_agg(
      jsonb_build_object('assessment_date', x.assessment_date, 'stress_level', x.stress_level)
      ORDER BY x.assessment_date, x.created_at, x.id
    )
    INTO v_trend
    FROM (
      SELECT s.id, s.assessment_date, s.stress_level, s.created_at
      FROM public.student_stress_assessments s
      WHERE s.institution_id = v_inst AND s.student_id = p_student_id
        AND s.psychologist_id = v_shared.psychologist_id AND s.stress_level IS NOT NULL
        AND s.assessment_date <= v_shared.trend_through_date
        AND s.created_at <= v_shared.trend_through_time
      ORDER BY s.assessment_date DESC, s.created_at DESC, s.id DESC
      LIMIT 12
    ) x;
  END IF;

  RETURN QUERY SELECT true, v_shared.stress_level, v_shared.assessment_date,
    v_shared.updated_at, v_shared.guidance_summary, v_trend;
END;
$$;

CREATE OR REPLACE FUNCTION public.read_student_approved_guidance(p_student_id uuid)
RETURNS TABLE(
  id uuid,
  student_id uuid,
  report_title text,
  report_date date,
  next_review_date date,
  psychologist_name text,
  psychologist_designation text,
  student_approved_content jsonb,
  shared_stress_level smallint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT gr.id, gr.student_id, gr.report_title, gr.report_date, gr.next_review_date,
    stf.name, pp.designation, gr.student_approved_content,
    CASE WHEN gr.share_stress_level AND consent.include_stress THEN gr.shared_stress_level END
  FROM public.psychology_guidance_reports gr
  JOIN public.psychologist_profiles pp ON pp.id = gr.psychologist_id
  JOIN public.staff stf ON stf.id = pp.staff_id
  CROSS JOIN LATERAL (
    SELECT bool_or(prs.approved_fields->'include_stress_level' = 'true'::jsonb) AS include_stress
    FROM public.psychology_report_shares prs
    WHERE (prs.resource_id, prs.institution_id, prs.psychologist_id, prs.student_id) =
      (gr.id, gr.institution_id, gr.psychologist_id, gr.student_id)
      AND prs.resource_type = 'guidance_report' AND prs.recipient_type = 'student'
      AND prs.is_active AND prs.revoked_at IS NULL
    HAVING count(*) > 0
  ) consent
  WHERE gr.institution_id = public.actor_institution() AND gr.student_id = p_student_id
    AND gr.status IN ('published', 'updated') AND gr.share_with_student
    AND (
      public.actor_admin()
      OR public.actor_psychologist_id() = gr.psychologist_id
      OR public.staff_can_view_student(gr.student_id)
    )
  ORDER BY gr.report_date DESC, gr.updated_at DESC;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- =============================================================================
-- Migration: 202612010003_in_app_staff_messages.sql
-- =============================================================================
BEGIN;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS staff_message_audience text
    CHECK (staff_message_audience IN ('all_staff', 'selected_staff')),
  ADD COLUMN IF NOT EXISTS staff_message_sender text,
  ADD COLUMN IF NOT EXISTS staff_message_recipient_count integer
    CHECK (staff_message_recipient_count > 0);

CREATE TABLE IF NOT EXISTS public.notification_staff_recipients (
  notification_id uuid NOT NULL,
  institution_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  PRIMARY KEY (notification_id, staff_id),
  FOREIGN KEY (notification_id, institution_id) REFERENCES public.notifications(id, institution_id) ON DELETE CASCADE,
  FOREIGN KEY (staff_id, institution_id) REFERENCES public.staff(id, institution_id) ON DELETE CASCADE
);
ALTER TABLE public.notification_staff_recipients ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_staff_recipients FROM public, anon, authenticated;
GRANT SELECT ON public.notification_staff_recipients TO authenticated;
CREATE INDEX IF NOT EXISTS notification_staff_inbox_idx
  ON public.notification_staff_recipients (institution_id, staff_id, notification_id);

DROP POLICY IF EXISTS read_notification_staff_recipients ON public.notification_staff_recipients;
CREATE POLICY read_notification_staff_recipients ON public.notification_staff_recipients
  FOR SELECT TO authenticated USING (
    institution_id = (SELECT public.actor_institution())
    AND (
      (SELECT public.actor_admin())
      OR ((SELECT public.actor_role()) = 'staff' AND staff_id = (SELECT public.actor_staff()))
    )
  );

ALTER POLICY read_notifications ON public.notifications USING (
  institution_id = (SELECT public.actor_institution())
  AND (
    (SELECT public.actor_admin())
    OR (staff_message_audience IS NULL AND (staff_id IS NULL OR staff_id = (SELECT public.actor_staff())))
    OR (
      staff_message_audience IS NOT NULL
      AND (SELECT public.actor_role()) = 'staff'
      AND EXISTS (
        SELECT 1 FROM public.notification_staff_recipients r
        WHERE r.notification_id = notifications.id
          AND r.institution_id = notifications.institution_id
          AND r.staff_id = (SELECT public.actor_staff())
      )
    )
  )
);

-- Keep the existing institutional updates editable. Staff messages are issued by the RPC.
ALTER POLICY insert_notifications ON public.notifications WITH CHECK (
  institution_id = (SELECT public.actor_institution())
  AND (SELECT public.actor_admin())
  AND staff_message_audience IS NULL
  AND staff_message_sender IS NULL
  AND staff_message_recipient_count IS NULL
);

ALTER POLICY update_notifications ON public.notifications USING (
  institution_id = (SELECT public.actor_institution())
  AND (SELECT public.actor_admin())
  AND staff_message_audience IS NULL
) WITH CHECK (
  institution_id = (SELECT public.actor_institution())
  AND (SELECT public.actor_admin())
  AND staff_message_audience IS NULL
  AND staff_message_sender IS NULL
  AND staff_message_recipient_count IS NULL
);

CREATE OR REPLACE FUNCTION public.list_staff_message_recipients()
RETURNS TABLE(id uuid, name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT s.id, s.name
  FROM public.staff s
  WHERE public.actor_admin()
    AND s.institution_id = public.actor_institution()
    AND s.active
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.user_roles r ON r.profile_id = p.id AND r.institution_id = p.institution_id
      WHERE p.institution_id = s.institution_id AND p.staff_id = s.id AND p.active AND r.role = 'staff'
    )
  ORDER BY s.name, s.id;
$$;
REVOKE ALL ON FUNCTION public.list_staff_message_recipients() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.list_staff_message_recipients() TO authenticated;

CREATE OR REPLACE FUNCTION public.send_staff_message(
  p_request_id uuid, p_audience text, p_staff_ids uuid[], p_title text, p_body text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_inst uuid := public.actor_institution();
  v_title text := btrim(p_title);
  v_body text := btrim(p_body);
  v_requested uuid[];
  v_recipients uuid[];
  v_existing public.notifications;
  v_total integer;
BEGIN
  IF v_inst IS NULL OR public.actor_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501';
  END IF;

  IF p_request_id IS NULL OR p_audience IS NULL OR p_audience NOT IN ('all_staff', 'selected_staff')
    OR v_title IS NULL OR length(v_title) > 160 OR v_title !~ '[^[:space:]]'
    OR v_body IS NULL OR length(v_body) > 4000 OR v_body !~ '[^[:space:]]'
    OR cardinality(p_staff_ids) > 500 OR array_position(p_staff_ids, NULL::uuid) IS NOT NULL THEN
    RAISE EXCEPTION 'Check the recipients, title, and message.';
  END IF;

  v_requested := ARRAY(SELECT DISTINCT id FROM unnest(p_staff_ids) AS ids(id) ORDER BY id);
  IF (p_audience = 'selected_staff') <> (cardinality(v_requested) > 0) THEN
    RAISE EXCEPTION 'Choose all staff or select the staff members to receive this message.';
  END IF;

  -- Serialize retries for the same request before taking the recipient snapshot.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  SELECT * INTO v_existing FROM public.notifications WHERE id = p_request_id;
  IF FOUND THEN
    IF v_existing.institution_id = v_inst AND v_existing.staff_message_audience = p_audience
      AND v_existing.title = v_title AND v_existing.body = v_body
      AND (p_audience = 'all_staff' OR v_requested = ARRAY(
        SELECT r.staff_id FROM public.notification_staff_recipients r
        WHERE r.notification_id = p_request_id AND r.institution_id = v_inst ORDER BY r.staff_id
      )) THEN
      RETURN v_existing.staff_message_recipient_count;
    END IF;
    RAISE EXCEPTION 'This send request is already in use.' USING ERRCODE = '23505';
  END IF;

  v_recipients := ARRAY(
    SELECT r.id FROM public.list_staff_message_recipients() r
    WHERE p_audience = 'all_staff' OR r.id = ANY(v_requested)
    ORDER BY r.id
  );
  IF p_audience = 'selected_staff' AND v_recipients <> v_requested THEN
    RAISE EXCEPTION 'One or more selected staff accounts are no longer available. Refresh the recipient list and try again.';
  END IF;
  v_total := cardinality(v_recipients);
  IF v_total = 0 THEN
    RAISE EXCEPTION 'There are no active staff accounts in this audience.';
  END IF;

  INSERT INTO public.notifications (
    id, institution_id, title, body, staff_message_audience, staff_message_sender, staff_message_recipient_count
  ) VALUES (
    p_request_id, v_inst, v_title, v_body, p_audience,
    (SELECT display_name FROM public.current_actor()), v_total
  );
  INSERT INTO public.notification_staff_recipients(notification_id, institution_id, staff_id)
    SELECT p_request_id, v_inst, id FROM unnest(v_recipients) AS recipients(id);
  RETURN v_total;
END;
$$;
REVOKE ALL ON FUNCTION public.send_staff_message(uuid, text, uuid[], text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.send_staff_message(uuid, text, uuid[], text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- =============================================================================
-- Migration: 202612030001_optional_timetable_assignment.sql
-- =============================================================================
begin;

alter table public.timetable_entries
  alter column staff_assignment_id drop not null;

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

  if tg_op = 'UPDATE' and (old.staff_assignment_id, old.starts_at, old.ends_at, old.status) is distinct from (new.staff_assignment_id, new.starts_at, new.ends_at, new.status) then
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
  end if;

  select * into rules from public.institution_settings where institution_id = new.institution_id;
  local_start := new.starts_at at time zone coalesce(rules.timezone, 'Asia/Kolkata');
  local_end := new.ends_at at time zone coalesce(rules.timezone, 'Asia/Kolkata');
  if local_start::date <> local_end::date
    or local_end <= local_start
    or extract(isodow from local_start)::smallint = 7
    or not (
      (local_start::time >= time '06:00' and local_end::time <= time '08:00')
      or (local_start::time >= time '18:00' and local_end::time <= time '21:00')
    ) then
    raise exception 'Timetable classes must be Monday to Saturday within Morning (6:00 AM - 8:00 AM) or Evening (6:00 PM - 9:00 PM)';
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
    where e.institution_id = new.institution_id
      and e.event_type = 'holiday'
      and (e.batch_id is null or (new.staff_assignment_id is not null and e.batch_id = a.batch_id))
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
begin
  if not public.actor_admin() or p_weeks not between 2 and 52 then
    raise exception 'Invalid recurring schedule';
  end if;
  select timezone into zone from public.institution_settings limit 1;
  zone := coalesce(zone, 'Asia/Kolkata');
  starts := (p_value->>'starts_at')::timestamptz;
  ends := (p_value->>'ends_at')::timestamptz;
  for n in 0..p_weeks-1 loop
    return query insert into public.timetable_entries(institution_id, staff_assignment_id, title, starts_at, ends_at, recurrence_id)
      values(
        public.actor_institution(),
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

-- =============================================================================
-- Migration: 202612040001_timetable_class_and_evening_slots.sql
-- =============================================================================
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

-- =============================================================================
-- Migration: 202612050001_staff_subject_timetable_scope.sql
-- =============================================================================
begin;

create or replace function public.can_view_timetable_entry(p_assignment_id uuid, p_title text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare
  v_inst uuid := public.actor_institution();
  v_staff_id uuid := public.actor_staff();
  v_handled text;
  v_handled_list text[];
  v_assigned_subjects text[];
  v_all_subjects text[];
  v_catalog_subjects text[];
  v_sub text;
  v_other text;
  v_phrases text[];
  v_phrase text;
  v_matched boolean;
  v_blocked boolean;
  v_title text := lower(coalesce(trim(p_title), ''));
  v_asgn_staff uuid;
  v_asgn_active boolean;
  v_asgn_inst uuid;
begin
  if public.actor_admin() then
    return true;
  end if;

  if v_staff_id is null then
    return false;
  end if;

  if p_assignment_id is not null then
    select a.staff_id, a.active, a.institution_id
      into v_asgn_staff, v_asgn_active, v_asgn_inst
    from public.staff_assignments a
    where a.id = p_assignment_id;

    return v_asgn_inst = v_inst and coalesce(v_asgn_active, false) and v_asgn_staff = v_staff_id;
  end if;

  select s.handled_subjects into v_handled
  from public.staff s
  where s.id = v_staff_id and s.institution_id = v_inst;

  select coalesce(array_agg(distinct lower(trim(x))), '{}')
    into v_handled_list
  from unnest(string_to_array(coalesce(v_handled, ''), ',')) as x
  where trim(x) <> '';

  select coalesce(array_agg(distinct lower(trim(sub.name))), '{}')
    into v_assigned_subjects
  from public.staff_assignments a
  join public.subjects sub on sub.id = a.subject_id
  where a.institution_id = v_inst
    and a.staff_id = v_staff_id
    and a.active
    and trim(coalesce(sub.name, '')) <> '';

  select coalesce(array_agg(distinct sub), '{}')
    into v_all_subjects
  from unnest(v_handled_list || v_assigned_subjects) as sub;

  if coalesce(array_length(v_all_subjects, 1), 0) = 0 then
    return true;
  end if;

  if v_title = '' then
    return false;
  end if;

  select coalesce(array_agg(distinct lower(trim(name))), '{}')
    into v_catalog_subjects
  from public.subjects
  where institution_id = v_inst
    and trim(coalesce(name, '')) <> '';

  v_catalog_subjects := v_catalog_subjects || array[
    'mathematics','physics','chemistry','biology','computer science',
    'information practices (ip)','english','tamil','hindi','french',
    'sanskrit','science','social science','accountancy','business studies',
    'economics','history','geography','political science',
    'environmental science','general knowledge','physical education'
  ];

  foreach v_sub in array v_all_subjects loop
    v_phrases := array[v_sub] || case v_sub
      when 'mathematics' then array['math','maths']
      when 'computer science' then array['cs']
      when 'information practices (ip)' then array['information practices','ip']
      when 'physical education' then array['pe','p.e.']
      when 'environmental science' then array['evs']
      when 'general knowledge' then array['gk']
      else array[]::text[]
    end;

    v_matched := false;
    foreach v_phrase in array v_phrases loop
      if v_title ~* ('(^|[^a-z0-9])' || regexp_replace(v_phrase, '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '($|[^a-z0-9])') then
        v_matched := true;
        exit;
      end if;
    end loop;

    if not v_matched then
      continue;
    end if;

    v_blocked := false;
    foreach v_other in array v_catalog_subjects loop
      if not (v_other = any(v_all_subjects))
        and length(v_other) > length(v_sub)
        and position(v_sub in v_other) > 0
        and v_title ~* ('(^|[^a-z0-9])' || regexp_replace(v_other, '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '($|[^a-z0-9])') then
        v_blocked := true;
        exit;
      end if;
    end loop;

    if not v_blocked then
      return true;
    end if;
  end loop;

  return false;
end $$;

revoke all on function public.can_view_timetable_entry(uuid, text) from public, anon, authenticated;
grant execute on function public.can_view_timetable_entry(uuid, text) to authenticated;

drop policy if exists read_timetable_entries on public.timetable_entries;
create policy read_timetable_entries on public.timetable_entries for select to authenticated using (
  institution_id = (select public.actor_institution())
  and (
    (select public.actor_admin())
    or public.can_view_timetable_entry(staff_assignment_id, title)
  )
);

notify pgrst, 'reload schema';

commit;

-- =============================================================================
-- Migration: 202612060001_staff_subject_visibility.sql
-- =============================================================================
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

-- =============================================================================
-- Migration: 202612060002_independent_staff_class_assignments.sql
-- =============================================================================
begin;

-- Staff independently create/edit/delete class session assignments without admin permission;
-- administrators retain view-only access to staff-created assignments.
drop policy if exists insert_assignments on public.assignments;
create policy insert_assignments on public.assignments for insert to authenticated with check (
  institution_id = (select public.actor_institution())
  and not (select public.actor_admin())
  and (select public.actor_staff()) is not null
  and (public.can_teach(staff_assignment_id))
);

drop policy if exists update_assignments on public.assignments;
create policy update_assignments on public.assignments for update to authenticated using (
  institution_id = (select public.actor_institution())
  and not (select public.actor_admin())
  and (select public.actor_staff()) is not null
  and (public.can_teach(staff_assignment_id))
) with check (
  institution_id = (select public.actor_institution())
  and not (select public.actor_admin())
  and (select public.actor_staff()) is not null
  and (public.can_teach(staff_assignment_id))
);

grant delete on public.assignments to authenticated;
drop policy if exists delete_assignments on public.assignments;
create policy delete_assignments on public.assignments for delete to authenticated using (
  institution_id = (select public.actor_institution())
  and not (select public.actor_admin())
  and exists (
    select 1
    from public.staff_assignments a
    where a.id = assignments.staff_assignment_id
      and a.institution_id = assignments.institution_id
      and a.staff_id = (select public.actor_staff())
  )
);

drop policy if exists insert_assignment_topics on public.assignment_topics;
create policy insert_assignment_topics on public.assignment_topics for insert to authenticated with check (
  institution_id = (select public.actor_institution())
  and not (select public.actor_admin())
  and (select public.actor_staff()) is not null
  and exists (select 1 from public.assignments p where p.id = assignment_topics.assignment_id)
);

drop policy if exists update_assignment_topics on public.assignment_topics;
create policy update_assignment_topics on public.assignment_topics for update to authenticated using (
  institution_id = (select public.actor_institution())
  and not (select public.actor_admin())
  and (select public.actor_staff()) is not null
  and exists (select 1 from public.assignments p where p.id = assignment_topics.assignment_id)
) with check (
  institution_id = (select public.actor_institution())
  and not (select public.actor_admin())
  and (select public.actor_staff()) is not null
  and exists (select 1 from public.assignments p where p.id = assignment_topics.assignment_id)
);

drop policy if exists insert_assignment_submissions on public.assignment_submissions;
create policy insert_assignment_submissions on public.assignment_submissions for insert to authenticated with check (
  institution_id = (select public.actor_institution())
  and not (select public.actor_admin())
  and (select public.actor_staff()) is not null
  and exists (select 1 from public.assignments p where p.id = assignment_submissions.assignment_id)
);

drop policy if exists update_assignment_submissions on public.assignment_submissions;
create policy update_assignment_submissions on public.assignment_submissions for update to authenticated using (
  institution_id = (select public.actor_institution())
  and not (select public.actor_admin())
  and (select public.actor_staff()) is not null
  and exists (select 1 from public.assignments p where p.id = assignment_submissions.assignment_id)
) with check (
  institution_id = (select public.actor_institution())
  and not (select public.actor_admin())
  and (select public.actor_staff()) is not null
  and exists (select 1 from public.assignments p where p.id = assignment_submissions.assignment_id)
);

create or replace function public.save_work_topics(p_kind text, p_parent uuid, p_topics uuid[], p_questions jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  site uuid := public.actor_institution();
  allocation uuid;
  topic uuid;
  maximum numeric;
  question jsonb;
begin
  if p_kind = 'assignments' then
    select staff_assignment_id into allocation from public.assignments where institution_id = site and id = p_parent for update;
    if public.actor_admin() or allocation is null or public.actor_staff() is null or not public.can_teach(allocation) then
      raise exception 'This academic record is unavailable' using errcode = '42501';
    end if;
  elsif p_kind = 'assessments' then
    select staff_assignment_id, max_marks into allocation, maximum from public.assessments where institution_id = site and id = p_parent for update;
    if allocation is null or not public.can_teach(allocation) or not public.actor_permission('assessments') then
      raise exception 'This academic record is unavailable' using errcode = '42501';
    end if;
  else
    return false;
  end if;

  if coalesce(cardinality(p_topics), 0) > 250 or jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) > 60 then
    raise exception 'The topic or question list is invalid';
  end if;

  if p_kind = 'assignments' then
    delete from public.assignment_topics where assignment_id = p_parent;
    foreach topic in array p_topics loop
      insert into public.assignment_topics(institution_id, assignment_id, topic_id) values (site, p_parent, topic) on conflict do nothing;
    end loop;
  else
    if (select coalesce(sum((value->>'max_marks')::numeric), 0) from jsonb_array_elements(p_questions)) > maximum then
      raise exception 'The mapped questions exceed the assessment maximum';
    end if;
    if (select count(*) from jsonb_array_elements(p_questions)) <> (select count(distinct value->>'question_number') from jsonb_array_elements(p_questions)) then
      raise exception 'Use a different number for each question';
    end if;
    delete from public.assessment_topics where assessment_id = p_parent;
    foreach topic in array p_topics loop
      insert into public.assessment_topics(institution_id, assessment_id, topic_id) values (site, p_parent, topic) on conflict do nothing;
    end loop;
    delete from public.assessment_questions q where q.assessment_id = p_parent and not exists (
      select 1 from jsonb_array_elements(p_questions) where (value->>'question_number')::int = q.question_number
    );
    for question in select value from jsonb_array_elements(p_questions) loop
      insert into public.assessment_questions(institution_id, assessment_id, topic_id, question_number, max_marks)
      values (site, p_parent, (question->>'topic_id')::uuid, (question->>'question_number')::int, (question->>'max_marks')::numeric)
      on conflict(assessment_id, question_number) do update set topic_id = excluded.topic_id, max_marks = excluded.max_marks;
    end loop;
  end if;
  return true;
end $$;

commit;

-- =============================================================================
-- Migration: 202612060003_sample_physics_curriculum.sql
-- =============================================================================
begin;

do $$
declare
  v_sub record;
  v_year_id uuid;
  v_class_id uuid;
  v_syllabus_id uuid;
  v_chapter_id uuid;
  v_topic_id uuid;
  v_item jsonb;
  v_ch jsonb;
  v_tp jsonb;
  v_st jsonb;
  v_curriculum jsonb := '[
    {
      "className": "Class 6",
      "chapters": [
        {
          "position": 1,
          "name": "Motion and Measurement of Distances",
          "topics": [
            {
              "name": "Standard Units of Measurement",
              "description": "Measuring length using SI units and avoiding parallax error.",
              "minutes": 45,
              "weight": 1,
              "subtopics": [
                { "name": "SI units and accurate scale reading", "minutes": 20 },
                { "name": "Rectilinear, circular, and periodic motion", "minutes": 25 }
              ]
            }
          ]
        },
        {
          "position": 2,
          "name": "Light, Shadows and Electricity",
          "topics": [
            {
              "name": "Shadows, Pinhole Camera and Circuits",
              "description": "Light propagation and simple closed electric circuits.",
              "minutes": 45,
              "weight": 1,
              "subtopics": [
                { "name": "Transparent, translucent, and opaque objects", "minutes": 20 },
                { "name": "Electric cell, bulb, and simple switch circuit", "minutes": 25 }
              ]
            }
          ]
        }
      ]
    },
    {
      "className": "Class 7",
      "chapters": [
        {
          "position": 1,
          "name": "Heat and Temperature",
          "topics": [
            {
              "name": "Measuring Temperature and Heat Transfer",
              "description": "Thermometers and modes of thermal energy transfer.",
              "minutes": 50,
              "weight": 1,
              "subtopics": [
                { "name": "Clinical and laboratory thermometers", "minutes": 20 },
                { "name": "Conduction, convection, and radiation", "minutes": 30 }
              ]
            }
          ]
        },
        {
          "position": 2,
          "name": "Motion and Time",
          "topics": [
            {
              "name": "Speed and Simple Pendulum",
              "description": "Measuring time intervals and plotting distance-time graphs.",
              "minutes": 45,
              "weight": 1,
              "subtopics": [
                { "name": "Speed formula and uniform motion", "minutes": 20 },
                { "name": "Time period of a simple pendulum and graphs", "minutes": 25 }
              ]
            }
          ]
        }
      ]
    },
    {
      "className": "Class 8",
      "chapters": [
        {
          "position": 1,
          "name": "Force and Pressure",
          "topics": [
            {
              "name": "Contact and Non-Contact Forces",
              "description": "Effects of force on state of motion and shape, and fluid pressure.",
              "minutes": 50,
              "weight": 1,
              "subtopics": [
                { "name": "Muscular, frictional, magnetic, and electrostatic forces", "minutes": 25 },
                { "name": "Pressure exerted by solids, liquids, and gases", "minutes": 25 }
              ]
            }
          ]
        },
        {
          "position": 2,
          "name": "Light and Sound",
          "topics": [
            {
              "name": "Laws of Reflection and Sound Vibrations",
              "description": "Reflection from plane mirrors and characteristics of sound.",
              "minutes": 45,
              "weight": 1,
              "subtopics": [
                { "name": "Regular vs. diffused reflection and multiple images", "minutes": 20 },
                { "name": "Amplitude, frequency, and pitch of sound", "minutes": 25 }
              ]
            }
          ]
        }
      ]
    },
    {
      "className": "Class 9",
      "chapters": [
        {
          "position": 1,
          "name": "Motion and Laws of Force",
          "topics": [
            {
              "name": "Distance, Displacement and Equations of Motion",
              "description": "Graphical and algebraic description of uniformly accelerated motion.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Uniform vs. non-uniform motion and velocity-time graphs", "minutes": 25 },
                { "name": "Three equations of motion with numericals", "minutes": 35 }
              ]
            },
            {
              "name": "Newton Laws and Gravitation",
              "description": "Inertia, momentum, universal law of gravitation, and free fall.",
              "minutes": 50,
              "weight": 2,
              "subtopics": [
                { "name": "Inertia, F = ma, and conservation of momentum", "minutes": 25 },
                { "name": "Universal gravitation and acceleration due to gravity", "minutes": 25 }
              ]
            }
          ]
        },
        {
          "position": 2,
          "name": "Work, Energy and Sound",
          "topics": [
            {
              "name": "Mechanical Energy and Sound Waves",
              "description": "Work, kinetic/potential energy conservation, and wave propagation.",
              "minutes": 50,
              "weight": 1,
              "subtopics": [
                { "name": "Kinetic energy, potential energy, and conservation law", "minutes": 25 },
                { "name": "Longitudinal waves, echo, and reverberation", "minutes": 25 }
              ]
            }
          ]
        }
      ]
    },
    {
      "className": "Class 10",
      "chapters": [
        {
          "position": 1,
          "name": "Light — Reflection and Refraction",
          "topics": [
            {
              "name": "Spherical Mirrors and Ray Diagrams",
              "description": "Image formation in concave and convex mirrors and mirror formula.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Ray diagrams for concave and convex mirrors", "minutes": 30 },
                { "name": "New Cartesian sign convention and mirror formula", "minutes": 30 }
              ]
            },
            {
              "name": "Refraction Through Lenses",
              "description": "Snell law, refractive index, lens formula, and power of a lens.",
              "minutes": 55,
              "weight": 2,
              "subtopics": [
                { "name": "Laws of refraction and refractive index", "minutes": 25 },
                { "name": "Lens formula, magnification, and power in dioptres", "minutes": 30 }
              ]
            }
          ]
        },
        {
          "position": 2,
          "name": "Electricity and Magnetic Effects",
          "topics": [
            {
              "name": "Ohm Law and Resistor Combinations",
              "description": "Electric potential, resistance factors, and series/parallel circuits.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Ohm law, V-I characteristics, and resistivity", "minutes": 30 },
                { "name": "Equivalent resistance in series and parallel circuits", "minutes": 30 }
              ]
            },
            {
              "name": "Heating Effect and Electromagnetism",
              "description": "Joule heating, electric power, and magnetic field due to current.",
              "minutes": 50,
              "weight": 1,
              "subtopics": [
                { "name": "Joule law of heating and commercial unit of energy (kWh)", "minutes": 25 },
                { "name": "Right-hand thumb rule, solenoid, and Fleming left-hand rule", "minutes": 25 }
              ]
            }
          ]
        }
      ]
    },
    {
      "className": "Class 11",
      "chapters": [
        {
          "position": 1,
          "name": "Units and Measurements",
          "topics": [
            {
              "name": "SI Units and Dimensional Analysis",
              "description": "Fundamental units, dimensional formulas, and checking equation homogeneity.",
              "minutes": 50,
              "weight": 1,
              "subtopics": [
                { "name": "Fundamental and derived physical quantities", "minutes": 20 },
                { "name": "Dimensional equations and unit conversion", "minutes": 30 }
              ]
            },
            {
              "name": "Errors and Significant Figures",
              "description": "Measurement precision, error propagation, and rounding rules.",
              "minutes": 45,
              "weight": 1,
              "subtopics": [
                { "name": "Absolute, relative, and percentage errors", "minutes": 25 },
                { "name": "Rules for counting and rounding significant figures", "minutes": 20 }
              ]
            }
          ]
        },
        {
          "position": 2,
          "name": "Kinematics",
          "topics": [
            {
              "name": "Motion in a Straight Line",
              "description": "Instantaneous velocity, acceleration, graphs, and relative velocity.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Position-time and velocity-time graph analysis", "minutes": 30 },
                { "name": "Calculus derivation of kinematic equations and free fall", "minutes": 30 }
              ]
            },
            {
              "name": "Vectors and Projectile Motion",
              "description": "Vector resolution, projectile trajectory, and uniform circular motion.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Vector addition, dot product, and cross product", "minutes": 30 },
                { "name": "Time of flight, maximum height, and horizontal range", "minutes": 30 }
              ]
            }
          ]
        },
        {
          "position": 3,
          "name": "Laws of Motion",
          "topics": [
            {
              "name": "Newton Laws and Free-Body Diagrams",
              "description": "Equilibrium of concurrent forces, tension, and conservation of momentum.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Free-body diagrams for blocks, pulleys, and inclined planes", "minutes": 35 },
                { "name": "Impulse and conservation of linear momentum", "minutes": 25 }
              ]
            },
            {
              "name": "Friction and Circular Dynamics",
              "description": "Static/kinetic friction and motion on level and banked circular roads.",
              "minutes": 50,
              "weight": 2,
              "subtopics": [
                { "name": "Angle of friction and angle of repose", "minutes": 25 },
                { "name": "Centripetal force and banking of curved tracks", "minutes": 25 }
              ]
            }
          ]
        },
        {
          "position": 4,
          "name": "Work, Energy and Power",
          "topics": [
            {
              "name": "Work-Energy Theorem and Collisions",
              "description": "Work by variable forces, potential energy curves, and elastic/inelastic collisions.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Work done by spring force and conservative fields", "minutes": 30 },
                { "name": "Elastic and inelastic collisions in one dimension", "minutes": 30 }
              ]
            }
          ]
        }
      ]
    },
    {
      "className": "Class 12",
      "chapters": [
        {
          "position": 1,
          "name": "Electric Charges and Fields",
          "topics": [
            {
              "name": "Coulomb Law and Electric Field",
              "description": "Electrostatic force, superposition principle, electric field lines, and dipoles.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Coulomb law in vector form and superposition principle", "minutes": 30 },
                { "name": "Electric dipole field on axial and equatorial lines", "minutes": 30 }
              ]
            },
            {
              "name": "Electric Flux and Gauss Law",
              "description": "Surface area vector, Gauss theorem, and symmetric charge distributions.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Electric flux and statement of Gauss theorem", "minutes": 25 },
                { "name": "Field due to charged wire, plane sheet, and spherical shell", "minutes": 35 }
              ]
            }
          ]
        },
        {
          "position": 2,
          "name": "Current Electricity",
          "topics": [
            {
              "name": "Drift Velocity and Ohm Law",
              "description": "Microscopic origin of resistance, mobility, and temperature dependence.",
              "minutes": 50,
              "weight": 1,
              "subtopics": [
                { "name": "Drift velocity, relaxation time, and current density", "minutes": 25 },
                { "name": "EMF, internal resistance, and grouping of cells", "minutes": 25 }
              ]
            },
            {
              "name": "Kirchhoff Rules and Wheatstone Bridge",
              "description": "Multi-loop DC circuit analysis and balanced bridge conditions.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Kirchhoff junction and loop rules with circuit numericals", "minutes": 35 },
                { "name": "Balanced Wheatstone bridge and meter bridge applications", "minutes": 25 }
              ]
            }
          ]
        },
        {
          "position": 3,
          "name": "Moving Charges and Magnetism",
          "topics": [
            {
              "name": "Biot-Savart Law and Ampere Circuital Law",
              "description": "Magnetic fields produced by steady currents and solenoids.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Magnetic field on axis of circular current loop", "minutes": 30 },
                { "name": "Ampere law and magnetic field of a long solenoid", "minutes": 30 }
              ]
            },
            {
              "name": "Lorentz Force and Galvanometer",
              "description": "Motion of charges in magnetic fields, torque on a loop, and meters.",
              "minutes": 50,
              "weight": 1,
              "subtopics": [
                { "name": "Force between two parallel current-carrying conductors", "minutes": 25 },
                { "name": "Conversion of moving coil galvanometer to ammeter & voltmeter", "minutes": 25 }
              ]
            }
          ]
        },
        {
          "position": 4,
          "name": "Ray Optics and Optical Instruments",
          "topics": [
            {
              "name": "Reflection, Refraction and Total Internal Reflection",
              "description": "Spherical mirrors, critical angle, optical fibers, and prism dispersion.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Total internal reflection and optical fiber applications", "minutes": 30 },
                { "name": "Refraction through a prism and angle of minimum deviation", "minutes": 30 }
              ]
            },
            {
              "name": "Lenses and Optical Instruments",
              "description": "Refraction at spherical surfaces, thin lenses, microscopes, and telescopes.",
              "minutes": 55,
              "weight": 2,
              "subtopics": [
                { "name": "Lens maker formula and combination of thin lenses", "minutes": 30 },
                { "name": "Magnifying power of compound microscope and telescope", "minutes": 25 }
              ]
            }
          ]
        }
      ]
    }
  ]'::jsonb;
begin
  for v_sub in
    select id as subject_id, institution_id
    from public.subjects
    where lower(trim(name)) = 'physics'
  loop
    select id into v_year_id
    from public.academic_years
    where institution_id = v_sub.institution_id
    order by starts_on desc nulls last, created_at desc
    limit 1;

    if v_year_id is null then
      continue;
    end if;

    for v_item in select value from jsonb_array_elements(v_curriculum) loop
      select id into v_class_id
      from public.classes
      where institution_id = v_sub.institution_id
        and lower(trim(name)) = lower(trim(v_item->>'className'))
      limit 1;

      if v_class_id is null then
        continue;
      end if;

      insert into public.syllabi(institution_id, academic_year_id, class_id, subject_id, name)
      values (
        v_sub.institution_id,
        v_year_id,
        v_class_id,
        v_sub.subject_id,
        'Physics Curriculum - ' || (v_item->>'className')
      )
      on conflict (academic_year_id, class_id, subject_id) do nothing;

      select id into v_syllabus_id
      from public.syllabi
      where academic_year_id = v_year_id
        and class_id = v_class_id
        and subject_id = v_sub.subject_id
      limit 1;

      if v_syllabus_id is null then
        continue;
      end if;

      for v_ch in select value from jsonb_array_elements(v_item->'chapters') loop
        insert into public.chapters(institution_id, syllabus_id, name, position)
        values (
          v_sub.institution_id,
          v_syllabus_id,
          v_ch->>'name',
          coalesce((v_ch->>'position')::int, 1)
        )
        on conflict (syllabus_id, name) do nothing;

        select id into v_chapter_id
        from public.chapters
        where syllabus_id = v_syllabus_id
          and name = (v_ch->>'name')
        limit 1;

        if v_chapter_id is null then
          continue;
        end if;

        for v_tp in select value from jsonb_array_elements(v_ch->'topics') loop
          insert into public.topics(institution_id, chapter_id, name, description, estimated_minutes, weight)
          values (
            v_sub.institution_id,
            v_chapter_id,
            v_tp->>'name',
            v_tp->>'description',
            coalesce((v_tp->>'minutes')::int, 45),
            coalesce((v_tp->>'weight')::numeric, 1)
          )
          on conflict (chapter_id, name) do nothing;

          select id into v_topic_id
          from public.topics
          where chapter_id = v_chapter_id
            and name = (v_tp->>'name')
          limit 1;

          if v_topic_id is null then
            continue;
          end if;

          for v_st in select value from jsonb_array_elements(v_tp->'subtopics') loop
            insert into public.subtopics(institution_id, topic_id, name, estimated_minutes, weight)
            values (
              v_sub.institution_id,
              v_topic_id,
              v_st->>'name',
              coalesce((v_st->>'minutes')::int, 15),
              1
            )
            on conflict (topic_id, name) do nothing;
          end loop;
        end loop;
      end loop;
    end loop;
  end loop;
end $$;

commit;

-- =============================================================================
-- Migration: 202612060004_subtopic_in_progress_tracking.sql
-- =============================================================================
begin;

alter table public.session_topics
  add column if not exists status text not null default 'completed'
  check (status in ('completed', 'in_progress'));

alter table public.session_subtopics
  add column if not exists status text not null default 'completed'
  check (status in ('completed', 'in_progress'));

-- Re-evaluate existing topic_progress rows where a topic has subtopics so a topic
-- is marked completed only when all of its subtopics are completed.
with topic_sub_counts as (
  select
    tp.institution_id,
    tp.staff_assignment_id,
    tp.topic_id,
    count(st.id) as total_subtopics,
    count(subp.id) filter (where subp.status = 'completed') as done_subtopics,
    count(subp.id) filter (where subp.status in ('completed', 'in_progress')) as started_subtopics
  from public.topic_progress tp
  join public.subtopics st on st.topic_id = tp.topic_id
  left join public.topic_progress subp
    on subp.staff_assignment_id = tp.staff_assignment_id
   and subp.topic_id = tp.topic_id
   and subp.subtopic_id = st.id
  where tp.subtopic_id is null
  group by tp.institution_id, tp.staff_assignment_id, tp.topic_id
)
update public.topic_progress tp
set
  status = case
    when tsc.done_subtopics >= tsc.total_subtopics then 'completed'
    when tsc.started_subtopics > 0 then 'in_progress'
    else 'not_started'
  end,
  completion = case
    when tsc.done_subtopics >= tsc.total_subtopics then 100
    when tsc.started_subtopics > 0 then least(99, greatest(10, round((tsc.done_subtopics::numeric / tsc.total_subtopics) * 100)))
    else 0
  end,
  completed_on = case
    when tsc.done_subtopics >= tsc.total_subtopics then tp.completed_on
    else null
  end
from topic_sub_counts tsc
where tp.subtopic_id is null
  and tp.staff_assignment_id = tsc.staff_assignment_id
  and tp.topic_id = tsc.topic_id
  and tsc.total_subtopics > 0;

drop function if exists public.record_class_session(jsonb, uuid[], uuid[], jsonb);

create or replace function public.record_class_session(
  p_session jsonb,
  p_topics uuid[],
  p_subtopics uuid[],
  p_roster jsonb,
  p_in_progress_subtopics uuid[] default array[]::uuid[]
)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  sid uuid;
  a public.staff_assignments;
  existing public.class_sessions;
  scheduled public.timetable_entries;
  inst uuid := public.actor_institution();
  topic uuid;
  subtopic uuid;
  parent uuid;
  roster jsonb;
  eligible int;
  day date := (p_session->>'date')::date;
  request uuid := (p_session->>'request_id')::uuid;
  scheduled_id uuid := (p_session->>'timetable_id')::uuid;
  staff_assignment uuid := (p_session->>'staff_assignment_id')::uuid;
  state text := p_session->>'status';
  is_revision boolean := coalesce((p_session->>'revision')::boolean, false);
  started_at timestamptz := (p_session->>'actual_start')::timestamptz;
  ended_at timestamptz := (p_session->>'actual_end')::timestamptz;
  v_in_progress uuid[];
  v_affected_subtopics uuid[] := array[]::uuid[];
  v_affected_topics uuid[] := array[]::uuid[];
  v_touched_topics uuid[] := array[]::uuid[];
  v_child_count int;
  v_done_count int;
  v_prog_count int;
  v_has_completed boolean;
  v_has_in_progress boolean;
  v_min_day date;
  v_max_day date;
begin
  if inst is null or not public.actor_permission('record_sessions') or not public.can_teach(staff_assignment) or state is null or state not in ('draft','completed') or request is null then
    raise exception 'This teaching assignment is unavailable';
  end if;
  if jsonb_typeof(p_roster) is distinct from 'array' or jsonb_array_length(p_roster)>2000 or cardinality(p_topics)>500 or cardinality(p_subtopics)>500 or coalesce(cardinality(p_in_progress_subtopics),0)>500 then
    raise exception 'Invalid roster or topic list';
  end if;
  select * into a from public.staff_assignments where id=staff_assignment;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(scheduled_id,request)::text,13));
  if scheduled_id is not null then
    select * into scheduled from public.timetable_entries where id=scheduled_id for update;
    if scheduled.id is null or scheduled.staff_assignment_id<>a.id or scheduled.status='cancelled' or
      day<>(scheduled.starts_at at time zone coalesce((select timezone from public.institution_settings where institution_id=inst),'Asia/Kolkata'))::date then
      raise exception 'The timetable entry is unavailable';
    end if;
  end if;
  select * into existing from public.class_sessions
    where request_id=request or (scheduled_id is not null and timetable_id=scheduled_id) for update;
  if existing.id is not null and (existing.institution_id<>inst or existing.staff_assignment_id<>a.id or
    (existing.status='completed' and (state<>'completed' or existing.date<>day or existing.request_id<>request))) then
    raise exception 'The session has already been submitted or has a different assignment';
  end if;
  if existing.id is null then
    insert into public.class_sessions(institution_id,staff_assignment_id,timetable_id,date,duration_minutes,status,notes,revision,request_id,actual_start,actual_end)
    values(inst,a.id,scheduled_id,day,coalesce((p_session->>'duration_minutes')::int,45),state,p_session->>'notes',is_revision,request,started_at,ended_at) returning id into sid;
  else
    sid:=existing.id;
    update public.class_sessions set duration_minutes=coalesce((p_session->>'duration_minutes')::int,45),status=state,date=day,
      notes=p_session->>'notes',revision=is_revision,actual_start=started_at,
      actual_end=ended_at where id=sid;
  end if;

  for roster in select value from jsonb_array_elements(p_roster) loop
    insert into public.student_enrollments(institution_id,student_id,batch_id,starts_on)
      values(inst,(roster->>'student_id')::uuid,a.batch_id,day)
      on conflict do nothing;
  end loop;

  if state='completed' then
    select count(distinct student_id) into eligible from public.student_enrollments e
      where e.batch_id=a.batch_id and e.starts_on<=day and (e.ends_on is null or e.ends_on>=day);
    if eligible=0 then
      select count(distinct s.id) into eligible from public.students s
        where s.institution_id=inst and s.batch_id=a.batch_id and s.active;
    end if;
    if eligible<>jsonb_array_length(p_roster) or eligible<>(select count(distinct value->>'student_id') from jsonb_array_elements(p_roster)) then
      raise exception 'Record an attendance status for every eligible student';
    end if;
  end if;

  -- Capture previously linked topics and subtopics so edits recalculate topic_progress accurately
  select coalesce(array_agg(distinct ss.subtopic_id), array[]::uuid[])
    into v_affected_subtopics
  from public.session_subtopics ss where ss.session_id = sid;

  select coalesce(array_agg(distinct st.topic_id), array[]::uuid[])
    into v_affected_topics
  from public.session_topics st where st.session_id = sid;

  select coalesce(array_agg(distinct val), array[]::uuid[])
    into v_in_progress
  from unnest(coalesce(p_in_progress_subtopics, array[]::uuid[])) as val
  where not (val = any(coalesce(p_subtopics, array[]::uuid[])));

  delete from public.session_topics where session_id = sid;
  delete from public.session_subtopics where session_id = sid;

  -- Insert completed subtopics for this session
  foreach subtopic in array coalesce(p_subtopics, array[]::uuid[]) loop
    select topic_id into parent from public.subtopics where id = subtopic;
    if parent is null or not public.teachable_topic(a.id, parent) then
      raise exception 'A selected subtopic is outside this assignment';
    end if;
    insert into public.session_subtopics(institution_id, session_id, subtopic_id, revision, status)
      values (inst, sid, subtopic, is_revision, 'completed')
      on conflict (session_id, subtopic_id) do update set status = 'completed', revision = excluded.revision;
    v_affected_subtopics := array_append(v_affected_subtopics, subtopic);
    v_affected_topics := array_append(v_affected_topics, parent);
    v_touched_topics := array_append(v_touched_topics, parent);
  end loop;

  -- Insert in-progress subtopics for this session
  foreach subtopic in array coalesce(v_in_progress, array[]::uuid[]) loop
    select topic_id into parent from public.subtopics where id = subtopic;
    if parent is null or not public.teachable_topic(a.id, parent) then
      raise exception 'A selected subtopic is outside this assignment';
    end if;
    insert into public.session_subtopics(institution_id, session_id, subtopic_id, revision, status)
      values (inst, sid, subtopic, is_revision, 'in_progress')
      on conflict (session_id, subtopic_id) do update set status = 'in_progress', revision = excluded.revision;
    v_affected_subtopics := array_append(v_affected_subtopics, subtopic);
    v_affected_topics := array_append(v_affected_topics, parent);
    v_touched_topics := array_append(v_touched_topics, parent);
  end loop;

  -- Process explicitly selected topics (topics with no subtopics are directly completed;
  -- topics with subtopics derive their completion strictly from child subtopics)
  foreach topic in array coalesce(p_topics, array[]::uuid[]) loop
    if not public.teachable_topic(a.id, topic) then
      raise exception 'A selected topic is outside this assignment';
    end if;
    select count(*) into v_child_count from public.subtopics where topic_id = topic;
    v_affected_topics := array_append(v_affected_topics, topic);
    v_touched_topics := array_append(v_touched_topics, topic);
    if v_child_count = 0 then
      insert into public.session_topics(institution_id, session_id, topic_id, revision, status)
        values (inst, sid, topic, is_revision, 'completed')
        on conflict (session_id, topic_id) do update set status = 'completed', revision = excluded.revision;
    end if;
  end loop;

  if state = 'completed' and not is_revision then
    -- Recompute progress for every affected subtopic
    for subtopic in select distinct unnest(v_affected_subtopics) loop
      select topic_id into parent from public.subtopics where id = subtopic;
      if parent is null then continue; end if;
      v_affected_topics := array_append(v_affected_topics, parent);

      select
        coalesce(bool_or(ss.status = 'completed'), false),
        coalesce(bool_or(ss.status = 'in_progress'), false),
        min(cs.date),
        max(cs.date) filter (where ss.status = 'completed')
      into v_has_completed, v_has_in_progress, v_min_day, v_max_day
      from public.session_subtopics ss
      join public.class_sessions cs on cs.id = ss.session_id
      where cs.staff_assignment_id = a.id
        and cs.status = 'completed'
        and not cs.revision
        and ss.subtopic_id = subtopic;

      if v_has_completed then
        insert into public.topic_progress(institution_id, staff_assignment_id, topic_id, subtopic_id, completion, status, actual_starts_on, completed_on)
        values (inst, a.id, parent, subtopic, 100, 'completed', coalesce(v_min_day, day), coalesce(v_max_day, day))
        on conflict (staff_assignment_id, topic_id, subtopic_id) do update
          set completion = 100,
              status = 'completed',
              actual_starts_on = coalesce(public.topic_progress.actual_starts_on, excluded.actual_starts_on),
              completed_on = coalesce(excluded.completed_on, public.topic_progress.completed_on);
      elsif v_has_in_progress then
        insert into public.topic_progress(institution_id, staff_assignment_id, topic_id, subtopic_id, completion, status, actual_starts_on, completed_on)
        values (inst, a.id, parent, subtopic, 50, 'in_progress', coalesce(v_min_day, day), null)
        on conflict (staff_assignment_id, topic_id, subtopic_id) do update
          set completion = 50,
              status = 'in_progress',
              actual_starts_on = coalesce(public.topic_progress.actual_starts_on, excluded.actual_starts_on),
              completed_on = null;
      else
        delete from public.topic_progress
        where staff_assignment_id = a.id and topic_id = parent and subtopic_id = subtopic;
      end if;
    end loop;

    -- Recompute progress & session_topics status for every affected topic
    for topic in select distinct unnest(v_affected_topics) loop
      select count(*) into v_child_count from public.subtopics where topic_id = topic;
      if v_child_count > 0 then
        select
          count(*) filter (where tp.status = 'completed'),
          count(*) filter (where tp.status = 'in_progress')
        into v_done_count, v_prog_count
        from public.subtopics st
        left join public.topic_progress tp
          on tp.staff_assignment_id = a.id and tp.topic_id = topic and tp.subtopic_id = st.id
        where st.topic_id = topic;

        if v_done_count >= v_child_count then
          insert into public.topic_progress(institution_id, staff_assignment_id, topic_id, subtopic_id, completion, status, actual_starts_on, completed_on)
          values (inst, a.id, topic, null, 100, 'completed', day, day)
          on conflict (staff_assignment_id, topic_id, subtopic_id) do update
            set completion = 100,
                status = 'completed',
                completed_on = coalesce(public.topic_progress.completed_on, excluded.completed_on);

          if topic = any(v_touched_topics) then
            insert into public.session_topics(institution_id, session_id, topic_id, revision, status)
            values (inst, sid, topic, is_revision, 'completed')
            on conflict (session_id, topic_id) do update set status = 'completed', revision = excluded.revision;
          end if;
        elsif v_done_count > 0 or v_prog_count > 0 then
          insert into public.topic_progress(institution_id, staff_assignment_id, topic_id, subtopic_id, completion, status, actual_starts_on, completed_on)
          values (inst, a.id, topic, null, least(99, greatest(10, round(((v_done_count + v_prog_count * 0.5) / v_child_count) * 100))), 'in_progress', day, null)
          on conflict (staff_assignment_id, topic_id, subtopic_id) do update
            set completion = least(99, greatest(10, round(((v_done_count + v_prog_count * 0.5) / v_child_count) * 100))),
                status = 'in_progress',
                actual_starts_on = coalesce(public.topic_progress.actual_starts_on, day),
                completed_on = null;

          if topic = any(v_touched_topics) then
            insert into public.session_topics(institution_id, session_id, topic_id, revision, status)
            values (inst, sid, topic, is_revision, 'in_progress')
            on conflict (session_id, topic_id) do update set status = 'in_progress', revision = excluded.revision;
          end if;
        else
          delete from public.topic_progress
          where staff_assignment_id = a.id and topic_id = topic and subtopic_id is null;
        end if;
      else
        select exists (
          select 1 from public.session_topics st
          join public.class_sessions cs on cs.id = st.session_id
          where cs.staff_assignment_id = a.id and cs.status = 'completed' and not cs.revision and st.topic_id = topic and st.status = 'completed'
        ) into v_has_completed;

        if v_has_completed then
          insert into public.topic_progress(institution_id, staff_assignment_id, topic_id, subtopic_id, completion, status, actual_starts_on, completed_on)
          values (inst, a.id, topic, null, 100, 'completed', day, day)
          on conflict (staff_assignment_id, topic_id, subtopic_id) do update
            set completion = 100,
                status = 'completed',
                completed_on = coalesce(public.topic_progress.completed_on, excluded.completed_on);
        else
          delete from public.topic_progress
          where staff_assignment_id = a.id and topic_id = topic and subtopic_id is null;
        end if;
      end if;
    end loop;
  end if;

  if state='draft' then
    delete from public.attendance_records where session_id=sid;
    delete from public.student_observations where session_id=sid;
  end if;

  for roster in select value from jsonb_array_elements(p_roster) loop
    if roster->>'status' is not null then
      insert into public.attendance_records(institution_id,session_id,student_id,status,remarks)
      values(inst,sid,(roster->>'student_id')::uuid,roster->>'status',roster->>'remarks')
      on conflict(session_id,student_id) do update set status=excluded.status,remarks=excluded.remarks
      where (public.attendance_records.status,public.attendance_records.remarks) is distinct from (excluded.status,excluded.remarks);
    elsif state='completed' then
      raise exception 'Every student needs an attendance status';
    end if;
    insert into public.student_observations(institution_id,session_id,student_id,attentiveness,participation,understanding,completed_classwork,needs_support,follow_up,remarks)
      values(inst,sid,(roster->>'student_id')::uuid,roster->>'attentiveness',roster->>'participation',roster->>'understanding',
        coalesce((roster->>'completed_classwork')::boolean,false),coalesce((roster->>'needs_support')::boolean,false),
        coalesce((roster->>'follow_up')::boolean,false),roster->>'observation')
      on conflict(session_id,student_id) do update set attentiveness=excluded.attentiveness,participation=excluded.participation,
        understanding=excluded.understanding,completed_classwork=excluded.completed_classwork,needs_support=excluded.needs_support,
        follow_up=excluded.follow_up,remarks=excluded.remarks;
  end loop;

  return sid;
end;
$$;

grant execute on function public.record_class_session(jsonb, uuid[], uuid[], jsonb, uuid[]) to authenticated, service_role;

commit;

-- =============================================================================
-- Migration: 202612060005_standalone_student_observations.sql
-- =============================================================================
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

-- =============================================================================
-- Migration: 202612060006_independent_staff_upload_marks.sql
-- =============================================================================
begin;

-- Allow teaching staff to upload final/draft assessment marks for their assigned subjects/batches
-- independently of optional role_permissions toggles, while verifying subject/assignment ownership.
create or replace function public.save_assessment_roster(p_parent uuid, p_rows jsonb, p_draft boolean)
returns int language plpgsql security definer set search_path = '' as $$
declare
  site uuid := public.actor_institution();
  allocation uuid;
  v_asgn_staff uuid;
  v_sub_name text;
  input_row jsonb;
  sid uuid;
  mapped record;
begin
  select staff_assignment_id into allocation
  from public.assessments
  where id = p_parent and institution_id = site
  for update;

  if allocation is null or not public.can_teach(allocation) then
    raise exception 'This assessment is unavailable' using errcode = '42501';
  end if;

  if not public.actor_admin() then
    if public.actor_staff() is null then
      raise exception 'This assessment is unavailable' using errcode = '42501';
    end if;
    select a.staff_id, sub.name
      into v_asgn_staff, v_sub_name
    from public.staff_assignments a
    join public.subjects sub on sub.id = a.subject_id
    where a.id = allocation;

    if v_asgn_staff is distinct from public.actor_staff()
       and not public.actor_handles_subject(v_sub_name) then
      raise exception 'You can only upload marks for your assigned subjects' using errcode = '42501';
    end if;
  end if;

  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 2000 then
    raise exception 'The assessment roster is invalid';
  end if;

  for input_row in select value from jsonb_array_elements(p_rows) loop
    insert into public.assessment_scores(institution_id, assessment_id, student_id, status, marks, feedback, draft)
    values (site, p_parent, (input_row->>'student_id')::uuid, input_row->>'status', (input_row->>'marks')::numeric, input_row->>'feedback', p_draft)
    on conflict (assessment_id, student_id) do update
      set status = excluded.status,
          marks = excluded.marks,
          feedback = excluded.feedback,
          draft = excluded.draft
    returning id into sid;

    if input_row->>'status' <> 'evaluated' then
      delete from public.assessment_question_scores where score_id = sid;
    elsif jsonb_typeof(input_row->'question_marks') = 'object' then
      delete from public.assessment_question_scores where score_id = sid;
      for mapped in select key, value from jsonb_each_text(input_row->'question_marks') loop
        if mapped.value is null then continue; end if;
        insert into public.assessment_question_scores(institution_id, score_id, question_id, marks)
        values (site, sid, mapped.key::uuid, mapped.value::numeric);
      end loop;
      if (select sum(marks) from public.assessment_question_scores where score_id = sid) > (input_row->>'marks')::numeric then
        raise exception 'Mapped question marks exceed the student’s total score';
      end if;
    end if;
  end loop;

  return jsonb_array_length(p_rows);
end $$;

revoke all on function public.save_assessment_roster(uuid, jsonb, boolean) from public, anon;
grant execute on function public.save_assessment_roster(uuid, jsonb, boolean) to authenticated, service_role;

commit;

-- Record all bundled migrations so `npm run db:migrate` skips already-applied files
insert into public.schema_migrations(version) values('202611270001_schema.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611270002_access.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611270003_academic_workflows.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611270004_accounts.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611270005_delivery.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611270006_permissions_and_profiles.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611270007_files.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611270008_file_scope.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611270009_api_limits.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611270010_work_topics.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611270011_agent_privacy.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611280001_student_stream.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611280002_staff_handled_subjects.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611290001_flexible_attendance.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611290002_attendance_attentive_assignment.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611290003_flexible_teachable_topic.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611290004_fix_assignment_integrity_trigger.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202611300001_psychologist_portal.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202612010001_section_level_permissions.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202612010002_guidance_share_integrity.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202612010003_in_app_staff_messages.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202612030001_optional_timetable_assignment.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202612040001_timetable_class_and_evening_slots.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202612050001_staff_subject_timetable_scope.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202612060001_staff_subject_visibility.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202612060002_independent_staff_class_assignments.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202612060003_sample_physics_curriculum.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202612060004_subtopic_in_progress_tracking.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202612060005_standalone_student_observations.sql') on conflict do nothing;
insert into public.schema_migrations(version) values('202612060006_independent_staff_upload_marks.sql') on conflict do nothing;
