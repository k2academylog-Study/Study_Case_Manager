-- Track which shared guidance report versions each Admin or Staff user has opened
CREATE TABLE IF NOT EXISTS public.guidance_report_read_receipts (
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  report_id uuid NOT NULL,
  seen_version text NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (institution_id, user_id, report_id)
);

ALTER TABLE public.guidance_report_read_receipts ENABLE ROW LEVEL SECURITY;
