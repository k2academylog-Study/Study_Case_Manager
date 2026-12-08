BEGIN;
CREATE TABLE IF NOT EXISTS k2_website.admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL UNIQUE CHECK (char_length(username) BETWEEN 3 AND 80),
  password_hash text NOT NULL,
  must_change_password boolean NOT NULL DEFAULT true,
  totp_secret text,
  totp_pending text,
  totp_pending_at timestamptz,
  totp_last_step bigint NOT NULL DEFAULT -1,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS k2_website.admin_sessions (
  token_hash text PRIMARY KEY,
  admin_id uuid NOT NULL REFERENCES k2_website.admins(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  mfa_verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_sessions_user ON k2_website.admin_sessions(admin_id);
CREATE TABLE IF NOT EXISTS k2_website.login_limits (
  key_hash text PRIMARY KEY,
  attempts integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS k2_website.home_content (
  id text PRIMARY KEY CHECK (id='home'),
  draft jsonb NOT NULL,
  published jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1,
  published_version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS k2_website.content_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content jsonb NOT NULL,
  version integer NOT NULL,
  admin_id uuid REFERENCES k2_website.admins(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS k2_website.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid REFERENCES k2_website.admins(id),
  action text NOT NULL,
  detail text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS k2_website.media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_data bytea NOT NULL CHECK (octet_length(file_data) <= 5000000),
  uploaded_by uuid REFERENCES k2_website.admins(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
DO $$ DECLARE name text; BEGIN
  FOREACH name IN ARRAY ARRAY['admins','admin_sessions','login_limits','home_content','content_revisions','audit_logs','media_assets'] LOOP
    EXECUTE format('ALTER TABLE k2_website.%I ENABLE ROW LEVEL SECURITY',name);
    EXECUTE format('REVOKE ALL ON k2_website.%I FROM PUBLIC',name);
  END LOOP;
END $$;
COMMIT;
