BEGIN;

INSERT INTO public.institutions(id, name) VALUES
  ('a1000000-0000-4000-8000-000000000001', 'Messaging Test Academy'),
  ('a1000000-0000-4000-8000-000000000002', 'Other Messaging Academy');

INSERT INTO public.staff(id, institution_id, name, active) VALUES
  ('a2000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001', 'Staff A', true),
  ('a2000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000001', 'Staff B', true),
  ('a2000000-0000-4000-8000-000000000004', 'a1000000-0000-4000-8000-000000000001', 'Psychologist', true),
  ('a2000000-0000-4000-8000-000000000005', 'a1000000-0000-4000-8000-000000000001', 'Inactive Staff', false),
  ('a2000000-0000-4000-8000-000000000006', 'a1000000-0000-4000-8000-000000000002', 'Other Academy Staff', true);

INSERT INTO auth.users(id)
SELECT ('a3000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid
FROM generate_series(1, 6) AS i;

INSERT INTO public.profiles(id, user_id, institution_id, staff_id, display_name) VALUES
  ('a4000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', NULL, 'Test Admin'),
  ('a4000000-0000-4000-8000-000000000002', 'a3000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002', 'Staff A'),
  ('a4000000-0000-4000-8000-000000000003', 'a3000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000003', 'Staff B'),
  ('a4000000-0000-4000-8000-000000000004', 'a3000000-0000-4000-8000-000000000004', 'a1000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000004', 'Psychologist'),
  ('a4000000-0000-4000-8000-000000000005', 'a3000000-0000-4000-8000-000000000005', 'a1000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000005', 'Inactive Staff'),
  ('a4000000-0000-4000-8000-000000000006', 'a3000000-0000-4000-8000-000000000006', 'a1000000-0000-4000-8000-000000000002', 'a2000000-0000-4000-8000-000000000006', 'Other Academy Staff');

INSERT INTO public.user_roles(institution_id, profile_id, role)
SELECT institution_id, id, CASE display_name WHEN 'Test Admin' THEN 'admin' WHEN 'Psychologist' THEN 'psychologist' ELSE 'staff' END
FROM public.profiles WHERE institution_id IN ('a1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000002');

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  inst constant uuid := 'a1000000-0000-4000-8000-000000000001';
  staff_a constant uuid := 'a2000000-0000-4000-8000-000000000002';
  other_staff constant uuid := 'a2000000-0000-4000-8000-000000000006';
  broadcast uuid := gen_random_uuid();
  directed uuid := gen_random_uuid();
  rejected uuid := gen_random_uuid();
  legacy_notice uuid := gen_random_uuid();
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a3000000-0000-4000-8000-000000000001', true);
  IF (SELECT count(*) FROM public.list_staff_message_recipients()) <> 2 THEN
    RAISE EXCEPTION 'Staff messaging recipient list included unavailable accounts';
  END IF;
  INSERT INTO public.notifications (id, institution_id, title, body) VALUES (legacy_notice, inst, 'Legacy update', 'Existing notice');
  IF public.send_staff_message(broadcast, 'all_staff', '{}', 'Staff update', 'Staff notice') <> 2
    OR public.send_staff_message(directed, 'selected_staff', ARRAY[staff_a], 'Individual update', E'First line\nSecond line') <> 1
    OR public.send_staff_message(directed, 'selected_staff', ARRAY[staff_a], 'Individual update', E'First line\nSecond line') <> 1 THEN
    RAISE EXCEPTION 'Staff messages did not reach the selected number of recipients';
  END IF;
  IF (SELECT count(*) FROM public.notification_staff_recipients WHERE notification_id IN (broadcast, directed)) <> 3 THEN
    RAISE EXCEPTION 'Staff message retry duplicated delivery';
  END IF;
  BEGIN
    PERFORM public.send_staff_message(rejected, 'selected_staff', ARRAY[staff_a, other_staff], 'Unavailable staff', 'No partial send');
    RAISE EXCEPTION 'A cross-institution recipient was accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'One or more selected staff accounts%' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public.notifications WHERE id = rejected) THEN
    RAISE EXCEPTION 'An invalid staff message was partially sent';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', 'a3000000-0000-4000-8000-000000000002', true);
  IF (SELECT count(*) FROM public.notifications WHERE id IN (broadcast, directed, legacy_notice)) <> 3
    OR (SELECT staff_message_sender FROM public.notifications WHERE id = directed) IS DISTINCT FROM 'Test Admin'
    OR (SELECT count(*) FROM public.notification_staff_recipients WHERE notification_id = broadcast) <> 1 THEN
    RAISE EXCEPTION 'The selected staff inbox or recipient privacy is incorrect';
  END IF;
  BEGIN
    PERFORM public.send_staff_message(gen_random_uuid(), 'all_staff', '{}', 'Unauthorized send', 'Staff cannot send');
    RAISE EXCEPTION 'Staff could send an admin message';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM set_config('request.jwt.claim.sub', 'a3000000-0000-4000-8000-000000000003', true);
  IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE id = broadcast)
    OR EXISTS (SELECT 1 FROM public.notifications WHERE id = directed) THEN
    RAISE EXCEPTION 'An unselected staff account could see a directed message';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', 'a3000000-0000-4000-8000-000000000004', true);
  IF EXISTS (SELECT 1 FROM public.notifications WHERE id IN (broadcast, directed))
    OR NOT EXISTS (SELECT 1 FROM public.notifications WHERE id = legacy_notice) THEN
    RAISE EXCEPTION 'Teaching staff messages were visible in the psychologist portal';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', 'a3000000-0000-4000-8000-000000000006', true);
  IF EXISTS (SELECT 1 FROM public.notifications WHERE id IN (broadcast, directed, legacy_notice)) THEN
    RAISE EXCEPTION 'Staff messages crossed an institution boundary';
  END IF;
END;
$$;

ROLLBACK;
