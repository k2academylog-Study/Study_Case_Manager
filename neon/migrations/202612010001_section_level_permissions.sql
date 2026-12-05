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
