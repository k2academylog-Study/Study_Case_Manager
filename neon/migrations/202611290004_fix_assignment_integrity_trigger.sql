-- Split guard_academic_work into separate trigger functions for assignments and assessments
-- Fixes error 42703: record "old" has no field "assessment_on" when updating assignments

BEGIN;

-- 1. Dedicated trigger function for assignments
CREATE OR REPLACE FUNCTION public.guard_assignment_work()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.assignment_submissions
    WHERE assignment_id = OLD.id
      AND ((marks IS NOT NULL AND (NEW.max_marks IS NULL OR marks > NEW.max_marks))
        OR OLD.staff_assignment_id <> NEW.staff_assignment_id OR OLD.assigned_on <> NEW.assigned_on)
  ) THEN
    RAISE EXCEPTION 'Existing submissions require the original roster, date, and a sufficient mark maximum';
  END IF;
  RETURN NEW;
END $$;

-- 2. Dedicated trigger function for assessments
CREATE OR REPLACE FUNCTION public.guard_assessment_work()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.assessment_scores
    WHERE assessment_id = OLD.id
      AND (marks > NEW.max_marks OR OLD.staff_assignment_id <> NEW.staff_assignment_id OR OLD.assessment_on <> NEW.assessment_on)
  ) THEN
    RAISE EXCEPTION 'Existing scores require the original roster, date, and a sufficient mark maximum';
  END IF;
  RETURN NEW;
END $$;

-- 3. Re-wire triggers
DROP TRIGGER IF EXISTS assignment_integrity ON public.assignments;
CREATE TRIGGER assignment_integrity
  BEFORE UPDATE ON public.assignments
  FOR EACH ROW EXECUTE FUNCTION public.guard_assignment_work();

DROP TRIGGER IF EXISTS assessment_integrity ON public.assessments;
CREATE TRIGGER assessment_integrity
  BEFORE UPDATE ON public.assessments
  FOR EACH ROW EXECUTE FUNCTION public.guard_assessment_work();

-- 4. Grant execute permissions
GRANT EXECUTE ON FUNCTION public.guard_assignment_work() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_assessment_work() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_work_topics(text, uuid, uuid[], jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_assessment_roster(uuid, jsonb, boolean) TO authenticated, service_role;

COMMIT;
