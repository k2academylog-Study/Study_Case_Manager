-- Idempotent performance indexes for Study Case Manager on Neon PostgreSQL.
-- Covers hot auth joins, RLS predicates, curriculum/practice lookups, notifications, psychology caseloads, and AI history.

CREATE INDEX IF NOT EXISTS idx_profiles_user_active
  ON public.profiles (user_id, active);

CREATE INDEX IF NOT EXISTS idx_user_roles_profile
  ON public.user_roles (profile_id);

CREATE INDEX IF NOT EXISTS idx_staff_assignments_inst_staff_active
  ON public.staff_assignments (institution_id, staff_id, batch_id, subject_id)
  WHERE active;

CREATE INDEX IF NOT EXISTS idx_students_inst_batch_active
  ON public.students (institution_id, batch_id)
  WHERE active;

CREATE INDEX IF NOT EXISTS idx_batches_inst_class
  ON public.batches (institution_id, class_id);

CREATE INDEX IF NOT EXISTS idx_syllabi_inst_class_subj
  ON public.syllabi (institution_id, class_id, subject_id);

CREATE INDEX IF NOT EXISTS idx_subtopics_inst_topic
  ON public.subtopics (institution_id, topic_id);

CREATE INDEX IF NOT EXISTS idx_notifications_inst_published
  ON public.notifications (institution_id, published_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_inst_staff
  ON public.notifications (institution_id, staff_id);

CREATE INDEX IF NOT EXISTS idx_notification_staff_recipients_staff
  ON public.notification_staff_recipients (staff_id, notification_id);

CREATE INDEX IF NOT EXISTS idx_class_sessions_inst_status_date
  ON public.class_sessions (institution_id, status, date);

CREATE INDEX IF NOT EXISTS idx_assignments_asgn_assigned_on
  ON public.assignments (staff_assignment_id, assigned_on);

CREATE INDEX IF NOT EXISTS idx_assessments_asgn_date
  ON public.assessments (staff_assignment_id, assessment_on);

CREATE INDEX IF NOT EXISTS idx_student_observations_inst_stu_date
  ON public.student_observations (institution_id, student_id, observed_on DESC);

CREATE INDEX IF NOT EXISTS idx_student_observations_staff
  ON public.student_observations (staff_id);

CREATE INDEX IF NOT EXISTS idx_psych_assessment_sections_inst_assess
  ON public.psychology_assessment_sections (institution_id, assessment_id);

CREATE INDEX IF NOT EXISTS idx_psych_monthly_ratings_inst_assess
  ON public.psychology_monthly_ratings (institution_id, assessment_id);

CREATE INDEX IF NOT EXISTS idx_psych_assessments_inst_stu
  ON public.psychology_assessments (institution_id, student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_psych_guidance_inst_stu
  ON public.psychology_guidance_reports (institution_id, student_id, report_date DESC);

CREATE INDEX IF NOT EXISTS idx_student_stress_inst_stu
  ON public.student_stress_assessments (institution_id, student_id, assessment_date DESC);

CREATE INDEX IF NOT EXISTS idx_psych_report_shares_staff_active
  ON public.psychology_report_shares (recipient_staff_id, is_active);

CREATE INDEX IF NOT EXISTS idx_school_exam_schedule_inst_date_class
  ON public.school_exam_schedule (institution_id, exam_on, class_id);

CREATE INDEX IF NOT EXISTS idx_ai_agent_runs_inst_user_created
  ON public.ai_agent_runs (institution_id, user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_messages_conv_created
  ON public.ai_messages (conversation_id, created_at);
