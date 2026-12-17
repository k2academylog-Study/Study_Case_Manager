-- Allow all teaching staff within an institution to view all classes, subjects,
-- and syllabi so substitute staff can mark attendance for any class/batch when
-- another staff member is unavailable.
-- Student/psychologist privacy and per-staff session/assignment isolation remain intact.

DROP POLICY IF EXISTS read_classes ON public.classes;
CREATE POLICY read_classes ON public.classes
  FOR SELECT
  USING (
    institution_id = (SELECT public.actor_institution() AS actor_institution)
    AND (
      (SELECT public.actor_admin() AS actor_admin)
      OR (SELECT public.actor_role() AS actor_role) = 'staff'::text
      OR EXISTS (
        SELECT 1
        FROM public.batches b
        WHERE b.class_id = classes.id
      )
    )
  );

DROP POLICY IF EXISTS read_subjects ON public.subjects;
CREATE POLICY read_subjects ON public.subjects
  FOR SELECT
  USING (
    institution_id = (SELECT public.actor_institution() AS actor_institution)
    AND (
      (SELECT public.actor_admin() AS actor_admin)
      OR (SELECT public.actor_role() AS actor_role) = 'staff'::text
      OR EXISTS (
        SELECT 1
        FROM public.staff_assignments a
        WHERE a.subject_id = subjects.id
          AND a.active
      )
      OR public.actor_handles_subject(name)
    )
  );

DROP POLICY IF EXISTS read_syllabi ON public.syllabi;
CREATE POLICY read_syllabi ON public.syllabi
  FOR SELECT
  USING (
    institution_id = (SELECT public.actor_institution() AS actor_institution)
    AND (
      (SELECT public.actor_admin() AS actor_admin)
      OR (SELECT public.actor_role() AS actor_role) = 'staff'::text
      OR EXISTS (
        SELECT 1
        FROM public.staff_assignments a
        JOIN public.batches b ON b.id = a.batch_id
        WHERE a.subject_id = syllabi.subject_id
          AND b.class_id = syllabi.class_id
          AND b.academic_year_id = syllabi.academic_year_id
          AND a.active
      )
      OR EXISTS (
        SELECT 1
        FROM public.subjects sub
        WHERE sub.id = syllabi.subject_id
          AND public.actor_handles_subject(sub.name)
      )
    )
  );
