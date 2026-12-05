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
