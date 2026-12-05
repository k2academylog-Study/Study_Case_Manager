import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { createRequire } from "node:module";

const rootDir = path.resolve(import.meta.dirname, "..");
const require = createRequire(path.join(rootDir, "apps", "web", "package.json"));
const { Client } = require("pg");

function loadDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  for (const candidate of [
    path.join(rootDir, "apps", "web", ".env.local"),
    path.join(rootDir, ".env.local"),
    path.join(rootDir, ".env"),
  ]) {
    if (!fs.existsSync(candidate)) continue;
    const raw = fs.readFileSync(candidate, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx === -1) continue;
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim().replace(/^(['"])(.*)\1$/, "$2");
      if (key === "DATABASE_URL" && val) return val;
    }
  }
  return "";
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

const databaseUrl = loadDatabaseUrl();
if (!databaseUrl) {
  console.error("DATABASE_URL is not set. Add your Neon connection string to apps/web/.env.local first.");
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const email = (process.env.ADMIN_EMAIL || (await rl.question("Administrator email: "))).trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD || (await rl.question("Administrator password (min 8 chars): "));
const institutionName = (process.env.INSTITUTION_NAME || (await rl.question("Institution name (e.g. K2 Academy): "))).trim() || "Study Case Manager";
const displayName = (process.env.ADMIN_NAME || (await rl.question("Admin display name (default: Administrator): "))).trim() || "Administrator";
rl.close();

if (!email || !email.includes("@")) {
  console.error("Valid administrator email is required.");
  process.exit(1);
}
if (!password || password.length < 8) {
  console.error("Password must be at least 8 characters.");
  process.exit(1);
}

const isLocal = /localhost|127\.0\.0\.1|::1/i.test(databaseUrl);
const client = new Client({
  connectionString: databaseUrl,
  ssl: isLocal ? false : { rejectUnauthorized: true },
});

await client.connect();

try {
  await client.query("begin");
  const { rows: existingUser } = await client.query("select id from auth.users where lower(email) = lower($1)", [email]);
  let userId;
  const passwordHash = hashPassword(password);
  if (existingUser.length > 0) {
    userId = existingUser[0].id;
    await client.query(
      "update auth.users set password_hash = $1, email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now() where id = $2",
      [passwordHash, userId]
    );
  } else {
    const { rows: inserted } = await client.query(
      "insert into auth.users(email, password_hash, email_confirmed_at) values($1, $2, now()) returning id",
      [email, passwordHash]
    );
    userId = inserted[0].id;
  }

  const { rows: existingProfile } = await client.query("select id from public.profiles where user_id = $1", [userId]);
  if (existingProfile.length > 0) {
    throw new Error("This email already belongs to an institutional profile.");
  }

  const { rows: instRows } = await client.query(
    "insert into public.institutions(name) values($1) returning id",
    [institutionName]
  );
  const institutionId = instRows[0].id;

  await client.query(
    "insert into public.institution_settings(institution_id, institution_name, contact_email) values($1, $2, $3)",
    [institutionId, institutionName, email]
  );

  const { rows: profileRows } = await client.query(
    "insert into public.profiles(institution_id, user_id, display_name) values($1, $2, $3) returning id",
    [institutionId, userId, displayName]
  );
  const profileId = profileRows[0].id;

  await client.query(
    "insert into public.user_roles(institution_id, profile_id, role) values($1, $2, 'admin')",
    [institutionId, profileId]
  );

  for (let grade = 6; grade <= 12; grade++) {
    await client.query(
      "insert into public.classes(institution_id, name) values($1, $2) on conflict(institution_id, name) do nothing",
      [institutionId, `Class ${grade}`]
    );
  }

  const startYear = new Date().getUTCFullYear();
  await client.query(
    `insert into public.academic_years(institution_id, name, starts_on, ends_on)
     values($1, $2, current_date, current_date + interval '1 year')
     on conflict(institution_id, name) do nothing`,
    [institutionId, `${startYear}-${startYear + 1}`]
  );

  await client.query("commit");
  console.log(`Bootstrapped institution "${institutionName}" and administrator ${email}.`);
} catch (err) {
  await client.query("rollback").catch(() => {});
  console.error("Bootstrap failed:", err.message);
  process.exit(1);
} finally {
  await client.end();
}
