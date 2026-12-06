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
