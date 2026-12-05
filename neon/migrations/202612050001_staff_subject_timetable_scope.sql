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
