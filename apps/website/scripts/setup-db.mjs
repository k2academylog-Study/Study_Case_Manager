import { appendFileSync, readFileSync, readdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";

if (!process.env.DATABASE_URL) throw new Error("Set the website DATABASE_URL in apps/website/.env.local.");
const target = new URL(process.env.DATABASE_URL);
const scmEnv = readFileSync(new URL("../../web/.env.local", import.meta.url), "utf8");
const scmLine = scmEnv.split(/\r?\n/).find(line => /^DATABASE_URL\s*=/.test(line));
if (!scmLine) throw new Error("Cannot verify SCM endpoint isolation. Refusing setup.");
const scm = new URL(scmLine.slice(scmLine.indexOf("=") + 1).trim().replace(/^['"]|['"]$/g, ""));
const host = url => url.hostname.replace("-pooler.", ".");
if (host(target) === host(scm)) throw new Error("Website DATABASE_URL points at SCM. Refusing setup.");
target.searchParams.set("sslmode", "verify-full");
const pool = new Pool({ connectionString: target.toString(), connectionTimeoutMillis: 10000, statement_timeout: 20000 });
try {
  const directory = new URL("../neon/migrations/", import.meta.url);
  for (const name of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    await pool.query(readFileSync(new URL(name, directory), "utf8"));
  }
  const content = readFileSync(new URL("../lib/home-defaults.json", import.meta.url), "utf8");
  await pool.query("INSERT INTO k2_website.home_content(id,draft,published) VALUES('home',$1,$1) ON CONFLICT(id) DO NOTHING", [content]);
  if (!process.env.WEBSITE_ADMIN_KEY) {
    appendFileSync(new URL("../.env.local", import.meta.url), `\nWEBSITE_ADMIN_KEY=${randomBytes(32).toString('hex')}\n`);
  }
  console.log("Website schema and initial landing content are ready. SCM database was not connected to or modified.");
} catch {
  console.error("Website database setup failed. Check connectivity and migration permissions.");
  process.exitCode = 1;
} finally { await pool.end(); }
