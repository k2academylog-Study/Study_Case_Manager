import fs from "node:fs";
import path from "node:path";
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

const databaseUrl = loadDatabaseUrl();
if (!databaseUrl) {
  console.error("DATABASE_URL is not set. Add your Neon connection string to apps/web/.env.local first.");
  process.exit(1);
}

const isLocal = /localhost|127\.0\.0\.1|::1/i.test(databaseUrl);
const client = new Client({
  connectionString: databaseUrl,
  ssl: isLocal ? false : { rejectUnauthorized: true },
});

await client.connect();

try {
  console.log("Applying Neon compatibility schema (neon/01_compat.sql)...");
  const compatSql = fs.readFileSync(path.join(rootDir, "neon", "01_compat.sql"), "utf8");
  await client.query(compatSql);

  const migrationsDir = path.join(rootDir, "supabase", "migrations");
  const files = fs
    .readdirSync(migrationsDir)
    .filter(name => name.endsWith(".sql"))
    .sort();

  const { rows: appliedRows } = await client.query("select version from public.schema_migrations");
  const applied = new Set(appliedRows.map(r => r.version));

  let ran = 0;
  for (const file of files) {
    if (applied.has(file)) {
      console.log(`  [skip] ${file}`);
      continue;
    }
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    console.log(`  [run]  ${file}`);
    try {
      await client.query(sql);
      await client.query("insert into public.schema_migrations(version) values($1) on conflict do nothing", [file]);
      ran++;
    } catch (err) {
      await client.query("rollback").catch(() => {});
      console.error(`Migration failed on ${file}:`, err.message);
      process.exit(1);
    }
  }

  const { rows: schemaSummary } = await client.query(`
    select table_schema, count(*)::int as tables
    from information_schema.tables
    where table_schema in ('public', 'auth', 'storage', 'scm_agent')
    group by table_schema
    order by table_schema
  `);
  const { rows: migSummary } = await client.query(
    "select count(*)::int as count from public.schema_migrations"
  );
  const { rows: checkRows } = await client.query(`
    select
      exists(select 1 from information_schema.columns where table_schema='public' and table_name='timetable_entries' and column_name='class_id') as has_timetable_class_id,
      exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and proname='can_view_timetable_entry') as has_timetable_scope_fn,
      exists(select 1 from information_schema.tables where table_schema='public' and table_name='psychologist_profiles') as has_psychology,
      exists(select 1 from information_schema.tables where table_schema='public' and table_name='notification_staff_recipients') as has_notifications
  `);
  console.log(`Done. Applied ${ran} new migration(s); ${files.length} total checked (${migSummary[0]?.count ?? 0} recorded).`);
  console.log("Database schemas:", schemaSummary.map(r => `${r.table_schema}=${r.tables} tables`).join(", "));
  console.log("Schema checks:", checkRows[0]);
} finally {
  await client.end();
}
