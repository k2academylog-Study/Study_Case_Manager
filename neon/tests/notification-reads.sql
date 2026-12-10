begin;

insert into public.institutions (id, name) values
  ('a5000000-0000-4000-8000-000000000001', 'Notification Reads Academy'),
  ('a5000000-0000-4000-8000-000000000002', 'Other Reads Academy');

insert into public.staff (id, institution_id, name) values
  ('a5100000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', 'First reader'),
  ('a5100000-0000-4000-8000-000000000002', 'a5000000-0000-4000-8000-000000000001', 'Second reader');

insert into auth.users (id, email) values
  ('a5200000-0000-4000-8000-000000000001', 'first-notification-reader@example.test'),
  ('a5200000-0000-4000-8000-000000000002', 'second-notification-reader@example.test');

insert into public.profiles (id, user_id, institution_id, staff_id, display_name) values
  ('a5300000-0000-4000-8000-000000000001', 'a5200000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', 'a5100000-0000-4000-8000-000000000001', 'First reader'),
  ('a5300000-0000-4000-8000-000000000002', 'a5200000-0000-4000-8000-000000000002', 'a5000000-0000-4000-8000-000000000001', 'a5100000-0000-4000-8000-000000000002', 'Second reader');

insert into public.user_roles (institution_id, profile_id, role)
select institution_id, id, 'staff' from public.profiles
where id in ('a5300000-0000-4000-8000-000000000001', 'a5300000-0000-4000-8000-000000000002');

insert into public.notifications (id, institution_id, staff_id, title, body) values
  ('a5400000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', null, 'Shared update', 'Both staff can read this.'),
  ('a5400000-0000-4000-8000-000000000002', 'a5000000-0000-4000-8000-000000000001', 'a5100000-0000-4000-8000-000000000002', 'Directed update', 'Only the second staff member can read this.'),
  ('a5400000-0000-4000-8000-000000000003', 'a5000000-0000-4000-8000-000000000002', null, 'Other institution', 'Neither staff member can read this.');

set local role authenticated;

do $$
declare
  first_reader constant uuid := 'a5200000-0000-4000-8000-000000000001';
  second_reader constant uuid := 'a5200000-0000-4000-8000-000000000002';
  institution constant uuid := 'a5000000-0000-4000-8000-000000000001';
  shared_notice constant uuid := 'a5400000-0000-4000-8000-000000000001';
  directed_notice constant uuid := 'a5400000-0000-4000-8000-000000000002';
  other_institution_notice constant uuid := 'a5400000-0000-4000-8000-000000000003';
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', first_reader)::text, true);
  perform set_config('request.jwt.claim.sub', first_reader::text, true);
  if public.mark_notifications_read(array[shared_notice, shared_notice, directed_notice, other_institution_notice])
     is distinct from jsonb_build_array(shared_notice) then
    raise exception 'Mark read acknowledged notifications outside the visible inbox';
  end if;
  perform public.mark_notifications_read(array[shared_notice]);
  if (select count(*) from public.notification_read_receipts) <> 1 then
    raise exception 'Mark read retries failed to preserve one receipt';
  end if;

  begin
    insert into public.notification_read_receipts (user_id, notification_id, institution_id)
    values (second_reader, shared_notice, institution);
    raise exception 'A staff member wrote on behalf of another account';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', second_reader)::text, true);
  perform set_config('request.jwt.claim.sub', second_reader::text, true);
  if exists (select 1 from public.notification_read_receipts) then
    raise exception 'A staff member could read another account''s receipts';
  end if;
  perform public.mark_notifications_read(array[shared_notice, directed_notice]);
  if (select count(*) from public.notification_read_receipts) <> 2 then
    raise exception 'A different staff account could not mark its own inbox read';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', first_reader)::text, true);
  perform set_config('request.jwt.claim.sub', first_reader::text, true);
  if (select count(*) from public.notification_read_receipts where notification_id = shared_notice) <> 1 then
    raise exception 'The original receipt was unavailable when returning to the staff account';
  end if;
end;
$$;

rollback;
