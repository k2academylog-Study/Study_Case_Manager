-- Neon Setup part2.sql — Run in order (part1 -> part5) in Neon SQL Editor.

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

