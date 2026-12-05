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
