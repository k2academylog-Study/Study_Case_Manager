BEGIN;
ALTER TABLE k2_website.admins ADD COLUMN IF NOT EXISTS neon_user_id text;
CREATE UNIQUE INDEX IF NOT EXISTS website_admin_neon_identity ON k2_website.admins(neon_user_id);
COMMIT;
