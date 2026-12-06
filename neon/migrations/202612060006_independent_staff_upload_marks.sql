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
