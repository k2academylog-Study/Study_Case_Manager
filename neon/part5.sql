-- Neon Setup part5.sql — Run in order (part1 -> part5) in Neon SQL Editor.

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
