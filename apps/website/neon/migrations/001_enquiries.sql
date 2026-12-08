BEGIN;
CREATE SCHEMA IF NOT EXISTS k2_website;
REVOKE ALL ON SCHEMA k2_website FROM PUBLIC;
CREATE TABLE IF NOT EXISTS k2_website.enquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  parent_name text NOT NULL CHECK (char_length(parent_name) BETWEEN 2 AND 120),
  student_name text CHECK (char_length(student_name) <= 120),
  phone text NOT NULL CHECK (char_length(phone) BETWEEN 8 AND 25),
  email text NOT NULL CHECK (char_length(email) <= 254),
  current_class text NOT NULL,
  programme text NOT NULL,
  preferred_contact text NOT NULL CHECK (preferred_contact IN ('phone','email','whatsapp')),
  message text NOT NULL CHECK (char_length(message) BETWEEN 5 AND 2000),
  consent boolean NOT NULL CHECK (consent),
  consent_version text NOT NULL,
  email_fingerprint text NOT NULL,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','follow_up_required','interested','admission_confirmed','closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS enquiries_email_time ON k2_website.enquiries(email_fingerprint,created_at);
ALTER TABLE k2_website.enquiries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON k2_website.enquiries FROM PUBLIC;
COMMENT ON TABLE k2_website.enquiries IS 'Private website enquiries. Access only through the authorized website server; never exposed as public content.';
COMMIT;
