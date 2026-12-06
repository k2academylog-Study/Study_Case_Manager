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
