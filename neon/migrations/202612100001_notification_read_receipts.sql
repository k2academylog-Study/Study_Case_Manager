begin;

create table public.notification_read_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  notification_id uuid not null,
  institution_id uuid not null,
  read_at timestamptz not null default now(),
  primary key (user_id, notification_id),
  foreign key (notification_id, institution_id)
    references public.notifications(id, institution_id) on delete cascade
);

create index notification_read_receipts_notification_idx
  on public.notification_read_receipts (notification_id);

alter table public.notification_read_receipts enable row level security;
revoke all on public.notification_read_receipts from public, anon, authenticated;
grant select, insert on public.notification_read_receipts to authenticated;

create policy read_own_notification_receipts on public.notification_read_receipts
  for select to authenticated using (
    user_id = (select auth.uid())
    and institution_id = (select public.actor_institution())
  );

create policy insert_own_notification_receipts on public.notification_read_receipts
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and institution_id = (select public.actor_institution())
    and exists (
      select 1
      from public.notifications as notification
      where notification.id = notification_read_receipts.notification_id
        and notification.institution_id = notification_read_receipts.institution_id
    )
  );

-- The caller's notification policies determine which submitted IDs are visible.
create function public.mark_notifications_read(p_notification_ids uuid[])
returns jsonb language sql set search_path = '' as $$
  with visible as materialized (
    select id, institution_id
    from public.notifications
    where id = any(p_notification_ids)
      and (select public.actor_role()) in ('staff', 'psychologist')
  ), receipts as (
    insert into public.notification_read_receipts (user_id, notification_id, institution_id)
    select (select auth.uid()), id, institution_id from visible
    on conflict (user_id, notification_id) do nothing
  )
  select coalesce(jsonb_agg(id), '[]'::jsonb) from visible;
$$;

revoke all on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

commit;
