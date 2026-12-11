begin;

create index attendance_records_student_history on public.attendance_records (student_id, institution_id);
create index assessment_scores_student_history on public.assessment_scores (student_id, institution_id) where not draft;

create function public.read_psychologist_student_details(p_student_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  site uuid := public.actor_institution();
begin
  if not public.is_psychologist_assigned_student(p_student_id) then
    raise exception 'This student is unavailable.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'tests', (
      select coalesce(jsonb_agg(to_jsonb(test) order by test.date desc, test.id), '[]'::jsonb)
      from (
        select score.id, exam.assessment_on as date, exam.title, subject.name as subject,
          score.status, score.marks, exam.max_marks
        from public.assessment_scores score
        join public.assessments exam on (exam.id, exam.institution_id) = (score.assessment_id, score.institution_id)
        join public.staff_assignments assignment on (assignment.id, assignment.institution_id) = (exam.staff_assignment_id, exam.institution_id)
        join public.subjects subject on (subject.id, subject.institution_id) = (assignment.subject_id, assignment.institution_id)
        where score.student_id = p_student_id and score.institution_id = site and not score.draft
      ) test
    ),
    'schoolMarks', (
      select coalesce(jsonb_agg(to_jsonb(mark) order by mark.date desc, mark.title, mark.subject, mark.id), '[]'::jsonb)
      from (
        select exam.id::text || ':' || score.subject as id, exam.exam_on as date, exam.title,
          score.subject, score.marks, exam.max_marks
        from public.school_marks score
        join public.school_exams exam on (exam.id, exam.institution_id) = (score.exam_id, score.institution_id)
        where score.student_id = p_student_id and score.institution_id = site
      ) mark
    ),
    'attendance', (
      select coalesce(jsonb_agg(to_jsonb(entry) order by entry.date desc, entry.id), '[]'::jsonb)
      from (
        select record.id, session.date, subject.name as subject, record.status, record.attentive,
          record.assignment_submitted, record.remarks
        from public.attendance_records record
        join public.class_sessions session on (session.id, session.institution_id) = (record.session_id, record.institution_id)
        join public.staff_assignments assignment on (assignment.id, assignment.institution_id) = (session.staff_assignment_id, session.institution_id)
        join public.subjects subject on (subject.id, subject.institution_id) = (assignment.subject_id, assignment.institution_id)
        where record.student_id = p_student_id and record.institution_id = site and session.status = 'completed'
      ) entry
    )
  );
end;
$$;

revoke all on function public.read_psychologist_student_details(uuid) from public, anon, authenticated;
grant execute on function public.read_psychologist_student_details(uuid) to authenticated;

commit;
