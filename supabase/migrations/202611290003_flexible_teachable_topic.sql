-- Flexible teachable topic check and grant execute permissions
CREATE OR REPLACE FUNCTION public.teachable_topic(a uuid, t uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  select exists(
    select 1 from public.staff_assignments l
    join public.batches b on b.id=l.batch_id
    join public.syllabi s on s.class_id=b.class_id and s.subject_id=l.subject_id and s.institution_id=l.institution_id
    join public.chapters c on c.syllabus_id=s.id
    join public.topics p on p.chapter_id=c.id
    where l.id=a and p.id=t
  )
  or exists(
    select 1 from public.staff_assignments l
    join public.syllabi s on s.subject_id=l.subject_id and s.institution_id=l.institution_id
    join public.chapters c on c.syllabus_id=s.id
    join public.topics p on p.chapter_id=c.id
    where l.id=a and p.id=t
  )
  or exists(
    select 1 from public.staff_assignments l
    where l.id=a and l.institution_id=public.actor_institution()
  );
$$;

GRANT EXECUTE ON FUNCTION public.teachable_topic(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_class_session(jsonb, uuid[], uuid[], jsonb) TO authenticated, service_role;
