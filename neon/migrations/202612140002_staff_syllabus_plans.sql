begin;

-- The existing admin policy and admin-only save function remain in place.
create policy staff_read_assigned_syllabus_plans on public.syllabus_tracker_plans
  for select to authenticated using (
    institution_id = (select public.actor_institution())
    and (select public.actor_role()) = 'staff'
    and exists (
      select 1 from public.staff_assignments a
      where a.institution_id = syllabus_tracker_plans.institution_id
        and a.staff_id = (select public.actor_staff())
        and a.active
        and a.batch_id = syllabus_tracker_plans.batch_id
        and a.subject_id = syllabus_tracker_plans.subject_id
    )
  );

commit;
