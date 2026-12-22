-- Admin Guidance Report PIN storage (default PIN 0235 until updated by Admin in Settings)
CREATE TABLE IF NOT EXISTS public.admin_guidance_pins (
  institution_id uuid PRIMARY KEY REFERENCES public.institutions(id) ON DELETE CASCADE,
  pin_hash text NOT NULL,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_guidance_pins ENABLE ROW LEVEL SECURITY;
