import "server-only";
import { Pool, types } from "pg";
import { getRequestPgStore, isCloudflareWorkersRuntime } from "./pg-request-scope";

// Match PostgREST JSON serialization conventions so date strings, ISO timestamps, and numerics stay consistent.
types.setTypeParser(1082, value => value); // DATE -> YYYY-MM-DD
types.setTypeParser(1083, value => value); // TIME -> HH:MM:SS
types.setTypeParser(1114, value => (value ? value.replace(" ", "T") : value)); // TIMESTAMP
types.setTypeParser(1184, value => (value ? new Date(value).toISOString() : value)); // TIMESTAMPTZ -> ISO-8601
types.setTypeParser(1700, value => (value === null ? null : Number(value))); // NUMERIC -> number
types.setTypeParser(20, value => (value === null ? null : Number(value))); // INT8 -> number

export type DbError = {
  code?: string;
  message: string;
  details?: string;
  hint?: string;
};

export type QueryResult<T = any> =
  | {
      data: T;
      error: null;
    }
  | {
      data: null;
      error: DbError;
    };

const globalForPg = globalThis as unknown as {
  __scmPgPool?: Pool;
  __scmPgPoolUrl?: string;
  __scmRpcMetaCache?: Map<string, RpcMeta>;
};

type RpcMeta = {
  retset: boolean;
  isVoid: boolean;
  paramNames: string[];
  paramTypes: string[];
};

function sanitizeDbLog(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.replace(/postgres(?:ql)?:\/\/\S+/gi, "[REDACTED_DATABASE_URL]").slice(0, 500);
}

function createPool(url: string, max: number, idleTimeoutMillis: number): Pool {
  const isLocal = /localhost|127\.0\.0\.1|::1/i.test(url);
  const pool = new Pool({
    connectionString: url,
    ssl: isLocal ? false : { rejectUnauthorized: true },
    max,
    idleTimeoutMillis,
    connectionTimeoutMillis: 25_000,
    allowExitOnIdle: true,
  });
  pool.on?.("error", err => {
    const safeMsg = sanitizeDbLog(err);
    if ((pool as Pool & { __closing?: boolean }).__closing && safeMsg.includes("socket has been closed")) return;
    console.error("[scm-db] Idle client error:", safeMsg);
  });
  return pool;
}

export function getPool(): Pool {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured.");

  if (isCloudflareWorkersRuntime()) {
    // Cloudflare Workers isolate TCP sockets per request I/O context; never reuse a global pg.Pool across requests.
    const requestStore = getRequestPgStore();
    if (requestStore) {
      const existing = requestStore.pools.get(url);
      if (existing) return existing as Pool;
      const requestPool = createPool(url, 5, 10_000);
      requestStore.pools.set(url, requestPool);
      return requestPool;
    }
    return createPool(url, 2, 100);
  }

  if (globalForPg.__scmPgPool && globalForPg.__scmPgPoolUrl === url) {
    return globalForPg.__scmPgPool;
  }
  const pool = createPool(url, 10, 20_000);
  globalForPg.__scmPgPool = pool;
  globalForPg.__scmPgPoolUrl = url;
  return pool;
}

const IDENTIFIER_RE = /^[a-z_][a-z0-9_]*$/i;

function assertIdent(value: string): string {
  const trimmed = value.trim();
  if (!IDENTIFIER_RE.test(trimmed)) {
    throw new Error(`Invalid SQL identifier: ${value}`);
  }
  return `"${trimmed}"`;
}

function toDbError(err: unknown): DbError {
  if (err && typeof err === "object") {
    const e = err as { code?: string; message?: string; detail?: string; hint?: string };
    return {
      code: e.code,
      message: e.message || "Database query failed.",
      details: e.detail,
      hint: e.hint,
    };
  }
  return { message: String(err) };
}

type ParentJoinConfig = { fkColumn: string };

const INNER_PARENTS: Record<string, Record<string, ParentJoinConfig>> = {
  attendance_records: { class_sessions: { fkColumn: "session_id" } },
  student_observations: { class_sessions: { fkColumn: "session_id" } },
  session_topics: { class_sessions: { fkColumn: "session_id" } },
  session_subtopics: { class_sessions: { fkColumn: "session_id" } },
  assessment_scores: { assessments: { fkColumn: "assessment_id" } },
  assignment_submissions: { assignments: { fkColumn: "assignment_id" } },
  assessment_question_scores: { assessment_scores: { fkColumn: "score_id" } },
};

type EmbeddedRelationConfig = {
  kind: "many" | "one";
  foreignTable: string;
  localKey: string;
  foreignKey: string;
};

const EMBEDDED_RELATIONS: Record<string, Record<string, EmbeddedRelationConfig>> = {
  profiles: {
    user_roles: { kind: "many", foreignTable: "user_roles", localKey: "id", foreignKey: "profile_id" },
    staff: { kind: "one", foreignTable: "staff", localKey: "staff_id", foreignKey: "id" },
  },
  notifications: {
    notification_staff_recipients: {
      kind: "many",
      foreignTable: "notification_staff_recipients",
      localKey: "id",
      foreignKey: "notification_id",
    },
  },
};

function splitSelectTokens(input: string): string[] {
  const tokens: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) {
      const item = input.slice(start, i).trim();
      if (item) tokens.push(item);
      start = i + 1;
    }
  }
  const last = input.slice(start).trim();
  if (last) tokens.push(last);
  return tokens;
}

type FilterClause =
  | { kind: "op"; col: string; op: "=" | "<>" | ">=" | "<=" | ">" | "<" | "ILIKE"; val: unknown }
  | { kind: "is"; col: string; val: null | boolean }
  | { kind: "in"; col: string; vals: unknown[] }
  | { kind: "not"; col: string; op: string; val: unknown };

export type ExecutionContext = {
  userId?: string | null;
  asService?: boolean;
};

export type SqlStatement = {
  sql: string;
  params?: unknown[];
};

type NeonHttpField = { name: string; dataTypeID: number };
type NeonHttpResult = {
  fields?: NeonHttpField[];
  rows?: Record<string, unknown>[];
  rowCount?: number;
};

function parseNeonField(dataTypeID: number, value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== "string") return value;
  if (dataTypeID === 1700 || dataTypeID === 20) return Number(value);
  if (dataTypeID === 1114) return value.replace(" ", "T");
  if (dataTypeID === 1184) {
    const parsed = new Date(value.replace(" ", "T"));
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  }
  return value;
}

function normalizeNeonResult<T>(res: NeonHttpResult): { rows: T[]; rowCount: number } {
  const fields = res.fields ?? [];
  const rawRows = res.rows ?? [];
  if (fields.length === 0 || rawRows.length === 0) {
    return { rows: rawRows as T[], rowCount: res.rowCount ?? rawRows.length };
  }
  const typedFields = fields.filter(f => f.dataTypeID === 1700 || f.dataTypeID === 20 || f.dataTypeID === 1114 || f.dataTypeID === 1184);
  if (typedFields.length === 0) {
    return { rows: rawRows as T[], rowCount: res.rowCount ?? rawRows.length };
  }
  const rows = rawRows.map(row => {
    const out: Record<string, unknown> = { ...row };
    for (const f of typedFields) {
      if (Object.prototype.hasOwnProperty.call(out, f.name)) {
        out[f.name] = parseNeonField(f.dataTypeID, out[f.name]);
      }
    }
    return out as T;
  });
  return { rows, rowCount: res.rowCount ?? rows.length };
}

function neonHttpEndpoint(url: string, statements: SqlStatement[]): string | null {
  if (!isCloudflareWorkersRuntime()) return null;
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.endsWith(".neon.tech")) return null;
    for (const s of statements) {
      if (s.sql.includes("storage.objects")) return null;
      if ((s.params ?? []).some(p => Buffer.isBuffer(p) || p instanceof Uint8Array)) return null;
    }
    return `https://${parsed.hostname}/sql`;
  } catch {
    return null;
  }
}

function throwNeonHttpError(payload: Record<string, unknown>, status: number): never {
  const err = new Error(typeof payload.message === "string" ? payload.message : `Database HTTP error (${status}).`) as Error & {
    code?: string;
    detail?: string;
    hint?: string;
  };
  if (typeof payload.code === "string") err.code = payload.code;
  if (typeof payload.detail === "string") err.detail = payload.detail;
  if (typeof payload.hint === "string") err.hint = payload.hint;
  throw err;
}

async function runNeonHttpBatch<T = Record<string, unknown>>(
  endpoint: string,
  connectionString: string,
  ctx: ExecutionContext,
  statements: SqlStatement[]
): Promise<Array<{ rows: T[]; rowCount: number }>> {
  const sendSingle = ctx.asService && statements.length === 1;
  const txPrefix: SqlStatement[] = ctx.asService
    ? []
    : [
        {
          sql: "SELECT set_config('role', $1, true), set_config('request.jwt.claims', $2, true)",
          params: [
            ctx.userId ? "authenticated" : "anon",
            ctx.userId ? JSON.stringify({ sub: ctx.userId, role: "authenticated" }) : "{}",
          ],
        },
      ];
  const body = sendSingle
    ? { query: statements[0].sql, params: statements[0].params ?? [] }
    : { queries: [...txPrefix, ...statements].map(s => ({ query: s.sql, params: s.params ?? [] })) };

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Neon-Connection-String": connectionString,
    },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !payload) {
    throwNeonHttpError(payload ?? {}, response.status);
  }
  if (sendSingle) {
    return [normalizeNeonResult<T>(payload as unknown as NeonHttpResult)];
  }
  const results = Array.isArray(payload.results) ? (payload.results as NeonHttpResult[]) : [];
  const sliceStart = txPrefix.length;
  return results.slice(sliceStart).map(r => normalizeNeonResult<T>(r));
}

export async function execBatchWithContext<T = Record<string, unknown>>(
  ctx: ExecutionContext,
  statements: SqlStatement[]
): Promise<Array<{ rows: T[]; rowCount: number }>> {
  if (statements.length === 0) return [];
  const url = process.env.DATABASE_URL;
  if (url) {
    const endpoint = neonHttpEndpoint(url, statements);
    if (endpoint) {
      return runNeonHttpBatch<T>(endpoint, url, ctx, statements);
    }
  }

  const pool = getPool();
  if (ctx.asService) {
    return Promise.all(
      statements.map(async s => {
        const res = await pool.query(s.sql, s.params ?? []);
        return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
      })
    );
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('role', $1, true), set_config('request.jwt.claims', $2, true)", [
      ctx.userId ? "authenticated" : "anon",
      ctx.userId ? JSON.stringify({ sub: ctx.userId, role: "authenticated" }) : "{}",
    ]);
    const out: Array<{ rows: T[]; rowCount: number }> = [];
    for (const s of statements) {
      const res = await client.query(s.sql, s.params ?? []);
      out.push({ rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length });
    }
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function execWithContext<T = Record<string, unknown>>(
  ctx: ExecutionContext,
  sql: string,
  params: unknown[] = []
): Promise<{ rows: T[]; rowCount: number }> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const endpoint = neonHttpEndpoint(url, [{ sql, params }]);
    if (endpoint) {
      const [first] = await runNeonHttpBatch<T>(endpoint, url, ctx, [{ sql, params }]);
      return first;
    }
  }

  const pool = getPool();
  if (ctx.asService) {
    const res = await pool.query(sql, params);
    return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('role', $1, true), set_config('request.jwt.claims', $2, true)", [
      ctx.userId ? "authenticated" : "anon",
      ctx.userId ? JSON.stringify({ sub: ctx.userId, role: "authenticated" }) : "{}",
    ]);
    const res = await client.query(sql, params);
    await client.query("COMMIT");
    return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

class NeonTableBuilder<T = any[]> implements PromiseLike<QueryResult<T>> {
  private readonly table: string;
  private readonly ctx: ExecutionContext;
  private action: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private selectClause: string | null = "*";
  private payload: Record<string, unknown> | Record<string, unknown>[] | null = null;
  private upsertOpts: { onConflict?: string; ignoreDuplicates?: boolean } = {};
  private filters: FilterClause[] = [];
  private orders: { col: string; ascending: boolean }[] = [];
  private limitCount: number | null = null;
  private offsetCount: number | null = null;
  private singleMode: "none" | "single" | "maybeSingle" = "none";

  constructor(table: string, ctx: ExecutionContext) {
    assertIdent(table);
    this.table = table;
    this.ctx = ctx;
  }

  select(columns = "*") {
    if (this.action === "select") {
      this.selectClause = columns;
    } else {
      this.selectClause = columns;
    }
    return this;
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]) {
    this.action = "insert";
    this.selectClause = null;
    this.payload = values;
    return this;
  }

  update(values: Record<string, unknown>) {
    this.action = "update";
    this.selectClause = null;
    this.payload = values;
    return this;
  }

  upsert(
    values: Record<string, unknown> | Record<string, unknown>[],
    options: { onConflict?: string; ignoreDuplicates?: boolean } = {}
  ) {
    this.action = "upsert";
    this.selectClause = null;
    this.payload = values;
    this.upsertOpts = options;
    return this;
  }

  delete() {
    this.action = "delete";
    this.selectClause = null;
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push({ kind: "op", col, op: "=", val });
    return this;
  }

  neq(col: string, val: unknown) {
    this.filters.push({ kind: "op", col, op: "<>", val });
    return this;
  }

  gte(col: string, val: unknown) {
    this.filters.push({ kind: "op", col, op: ">=", val });
    return this;
  }

  lte(col: string, val: unknown) {
    this.filters.push({ kind: "op", col, op: "<=", val });
    return this;
  }

  gt(col: string, val: unknown) {
    this.filters.push({ kind: "op", col, op: ">", val });
    return this;
  }

  lt(col: string, val: unknown) {
    this.filters.push({ kind: "op", col, op: "<", val });
    return this;
  }

  ilike(col: string, val: string) {
    this.filters.push({ kind: "op", col, op: "ILIKE", val });
    return this;
  }

  is(col: string, val: null | boolean) {
    this.filters.push({ kind: "is", col, val });
    return this;
  }

  in(col: string, vals: unknown[]) {
    this.filters.push({ kind: "in", col, vals });
    return this;
  }

  not(col: string, op: string, val: unknown) {
    this.filters.push({ kind: "not", col, op, val });
    return this;
  }

  order(col: string, opts: { ascending?: boolean } = {}) {
    this.orders.push({ col, ascending: opts.ascending ?? true });
    return this;
  }

  limit(n: number) {
    this.limitCount = n;
    return this;
  }

  range(from: number, to: number) {
    this.offsetCount = Math.max(0, from);
    this.limitCount = Math.max(0, to - from + 1);
    return this;
  }

  single<R = any>(): NeonTableBuilder<R> {
    this.singleMode = "single";
    return this as unknown as NeonTableBuilder<R>;
  }

  maybeSingle<R = any>(): NeonTableBuilder<R | null> {
    this.singleMode = "maybeSingle";
    return this as unknown as NeonTableBuilder<R | null>;
  }

  then<TResult1 = QueryResult<T>, TResult2 = never>(
    onfulfilled?: ((value: QueryResult<T>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private resolveColRef(rawCol: string, joinedAliases: Map<string, string>, baseAlias = "_base"): string {
    if (rawCol.includes(".")) {
      const [rel, col] = rawCol.split(".");
      const alias = joinedAliases.get(rel);
      if (!alias) throw new Error(`Unknown relation reference: ${rawCol}`);
      return `${alias}.${assertIdent(col)}`;
    }
    return baseAlias ? `${baseAlias}.${assertIdent(rawCol)}` : assertIdent(rawCol);
  }

  private buildWhere(params: unknown[], joinedAliases: Map<string, string>, baseAlias = "_base"): string {
    if (this.filters.length === 0) return "";
    const parts: string[] = [];

    for (const f of this.filters) {
      const ref = this.resolveColRef(f.col, joinedAliases, baseAlias);
      if (f.kind === "op") {
        params.push(f.val);
        parts.push(`${ref} ${f.op} $${params.length}`);
      } else if (f.kind === "is") {
        if (f.val === null) parts.push(`${ref} IS NULL`);
        else parts.push(`${ref} IS ${f.val ? "TRUE" : "FALSE"}`);
      } else if (f.kind === "in") {
        if (!f.vals.length) {
          parts.push("FALSE");
        } else {
          const placeholders = f.vals.map(v => {
            params.push(v);
            return `$${params.length}`;
          });
          parts.push(`${ref} IN (${placeholders.join(", ")})`);
        }
      } else if (f.kind === "not") {
        if (f.op === "is" && f.val === null) {
          parts.push(`${ref} IS NOT NULL`);
        } else if (f.op === "is" && typeof f.val === "boolean") {
          parts.push(`${ref} IS NOT ${f.val ? "TRUE" : "FALSE"}`);
        } else if (f.op === "eq") {
          params.push(f.val);
          parts.push(`${ref} IS DISTINCT FROM $${params.length}`);
        } else if (f.op === "in" && Array.isArray(f.val)) {
          if (f.val.length === 0) {
            parts.push("TRUE");
          } else {
            const placeholders = f.val.map(v => {
              params.push(v);
              return `$${params.length}`;
            });
            parts.push(`(${ref} IS NULL OR ${ref} NOT IN (${placeholders.join(", ")}))`);
          }
        } else {
          throw new Error(`Unsupported .not() operator: ${f.op}`);
        }
      }
    }

    return parts.length ? ` WHERE ${parts.join(" AND ")}` : "";
  }

  private buildSelectProjection(columnsStr: string) {
    const tokens = splitSelectTokens(columnsStr);
    const selectParts: string[] = [];
    const innerJoins: string[] = [];
    const joinedAliases = new Map<string, string>();

    for (const token of tokens) {
      if (token === "*") {
        selectParts.push("_base.*");
        continue;
      }

      const embedMatch = token.match(/^([a-z_][a-z0-9_]*)(?:!(inner|left))?\((.*)\)$/i);
      if (embedMatch) {
        const [, relName, joinKind, innerColsRaw] = embedMatch;
        const innerCols = splitSelectTokens(innerColsRaw).map(assertIdent);

        if (joinKind?.toLowerCase() === "inner") {
          const parentCfg = INNER_PARENTS[this.table]?.[relName];
          if (!parentCfg) {
            throw new Error(`Unsupported inner join relation ${this.table} -> ${relName}`);
          }
          const alias = `_j_${relName}`;
          assertIdent(relName);
          joinedAliases.set(relName, alias);
          innerJoins.push(
            ` INNER JOIN public.${assertIdent(relName)} AS ${alias} ON ${alias}.id = _base.${assertIdent(parentCfg.fkColumn)}`
          );
          continue;
        }

        const relCfg = EMBEDDED_RELATIONS[this.table]?.[relName];
        if (!relCfg) {
          throw new Error(`Unsupported embedded relation ${this.table} -> ${relName}`);
        }
        const subAlias = "_rel";
        if (relCfg.kind === "many") {
          const jsonPairs = innerCols.map(c => `'${c.replaceAll('"', "")}', ${subAlias}.${c}`).join(", ");
          selectParts.push(
            `COALESCE((SELECT json_agg(json_build_object(${jsonPairs})) FROM public.${assertIdent(relCfg.foreignTable)} AS ${subAlias} WHERE ${subAlias}.${assertIdent(relCfg.foreignKey)} = _base.${assertIdent(relCfg.localKey)}), '[]'::json) AS ${assertIdent(relName)}`
          );
        } else {
          const subCols = innerCols.map(c => `${subAlias}.${c}`).join(", ");
          selectParts.push(
            `(SELECT row_to_json(_sub) FROM (SELECT ${subCols} FROM public.${assertIdent(relCfg.foreignTable)} AS ${subAlias} WHERE ${subAlias}.${assertIdent(relCfg.foreignKey)} = _base.${assertIdent(relCfg.localKey)} LIMIT 1) AS _sub) AS ${assertIdent(relName)}`
          );
        }
        continue;
      }

      selectParts.push(`_base.${assertIdent(token)}`);
    }

    if (selectParts.length === 0) selectParts.push("_base.*");
    return { selectSql: selectParts.join(", "), innerJoinsSql: innerJoins.join(""), joinedAliases };
  }

  private normalizeParamValue(v: unknown): unknown {
    if (v === undefined) return null;
    return v;
  }

  toSelectStatement(): SqlStatement {
    const params: unknown[] = [];
    const tableSql = `public.${assertIdent(this.table)}`;
    const { selectSql, innerJoinsSql, joinedAliases } = this.buildSelectProjection(this.selectClause || "*");
    const whereSql = this.buildWhere(params, joinedAliases, "_base");
    const orderSql = this.orders.length
      ? ` ORDER BY ${this.orders.map(o => `_base.${assertIdent(o.col)} ${o.ascending ? "ASC" : "DESC"}`).join(", ")}`
      : "";
    let limitSql = "";
    if (this.limitCount !== null) {
      params.push(this.limitCount);
      limitSql += ` LIMIT $${params.length}`;
    }
    if (this.offsetCount !== null) {
      params.push(this.offsetCount);
      limitSql += ` OFFSET $${params.length}`;
    }
    const sql = `SELECT ${selectSql} FROM ${tableSql} AS _base${innerJoinsSql}${whereSql}${orderSql}${limitSql}`;
    return { sql, params };
  }

  applyRows(rows: Record<string, unknown>[]): QueryResult<T> {
    return this.formatResult(rows);
  }

  private async execute(): Promise<QueryResult<T>> {
    try {
      const params: unknown[] = [];
      const tableSql = `public.${assertIdent(this.table)}`;

      if (this.action === "select") {
        const stmt = this.toSelectStatement();
        const { rows } = await execWithContext(this.ctx, stmt.sql, stmt.params ?? []);
        return this.formatResult(rows);
      }

      if (this.action === "insert" || this.action === "upsert") {
        const list = (Array.isArray(this.payload) ? this.payload : [this.payload ?? {}]).filter(Boolean);
        if (list.length === 0) return { data: ([] as unknown) as T, error: null };

        const colSet = new Set<string>();
        for (const item of list) {
          for (const [k, v] of Object.entries(item)) {
            if (v !== undefined) colSet.add(k);
          }
        }
        const cols = [...colSet];
        const colSql = cols.map(assertIdent).join(", ");
        const valuesGroups: string[] = [];
        for (const item of list) {
          const placeholders = cols.map(col => {
            params.push(this.normalizeParamValue(item[col]));
            return `$${params.length}`;
          });
          valuesGroups.push(`(${placeholders.join(", ")})`);
        }

        let conflictSql = "";
        if (this.action === "upsert") {
          const conflictCols = (this.upsertOpts.onConflict || "id")
            .split(",")
            .map(s => assertIdent(s.trim()))
            .filter(Boolean);
          if (this.upsertOpts.ignoreDuplicates) {
            conflictSql = ` ON CONFLICT (${conflictCols.join(", ")}) DO NOTHING`;
          } else {
            const conflictColNames = new Set(
              (this.upsertOpts.onConflict || "id").split(",").map(s => s.trim())
            );
            const updatable = cols.filter(c => !conflictColNames.has(c));
            if (updatable.length > 0) {
              conflictSql = ` ON CONFLICT (${conflictCols.join(", ")}) DO UPDATE SET ${updatable
                .map(c => `${assertIdent(c)} = EXCLUDED.${assertIdent(c)}`)
                .join(", ")}`;
            } else {
              conflictSql = ` ON CONFLICT (${conflictCols.join(", ")}) DO NOTHING`;
            }
          }
        }

        const returningSql = this.selectClause
          ? ` RETURNING ${splitSelectTokens(this.selectClause).map(c => (c === "*" ? "*" : assertIdent(c))).join(", ")}`
          : "";
        const sql = `INSERT INTO ${tableSql} (${colSql}) VALUES ${valuesGroups.join(", ")}${conflictSql}${returningSql}`;
        const { rows } = await execWithContext(this.ctx, sql, params);
        return this.selectClause ? this.formatResult(rows) : ({ data: null, error: null } as QueryResult<T>);
      }

      if (this.action === "update") {
        const patch = (this.payload ?? {}) as Record<string, unknown>;
        const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
        if (entries.length === 0) return { data: null, error: null } as unknown as QueryResult<T>;
        const setSql = entries
          .map(([k, v]) => {
            params.push(this.normalizeParamValue(v));
            return `${assertIdent(k)} = $${params.length}`;
          })
          .join(", ");
        const whereSql = this.buildWhere(params, new Map(), "");
        const returningSql = this.selectClause
          ? ` RETURNING ${splitSelectTokens(this.selectClause).map(c => (c === "*" ? "*" : assertIdent(c))).join(", ")}`
          : "";
        const sql = `UPDATE ${tableSql} SET ${setSql}${whereSql}${returningSql}`;
        const { rows } = await execWithContext(this.ctx, sql, params);
        return this.selectClause ? this.formatResult(rows) : ({ data: null, error: null } as QueryResult<T>);
      }

      if (this.action === "delete") {
        const whereSql = this.buildWhere(params, new Map(), "");
        const returningSql = this.selectClause
          ? ` RETURNING ${splitSelectTokens(this.selectClause).map(c => (c === "*" ? "*" : assertIdent(c))).join(", ")}`
          : "";
        const sql = `DELETE FROM ${tableSql}${whereSql}${returningSql}`;
        const { rows } = await execWithContext(this.ctx, sql, params);
        return this.selectClause ? this.formatResult(rows) : ({ data: null, error: null } as QueryResult<T>);
      }

      return { data: null, error: null } as unknown as QueryResult<T>;
    } catch (err) {
      return { data: null, error: toDbError(err) };
    }
  }

  private formatResult(rows: Record<string, unknown>[]): QueryResult<T> {
    if (this.singleMode === "single") {
      if (rows.length !== 1) {
        return {
          data: null,
          error: {
            code: "PGRST116",
            message: rows.length === 0 ? "Record not found." : "Multiple records returned.",
          },
        };
      }
      return { data: rows[0] as T, error: null };
    }
    if (this.singleMode === "maybeSingle") {
      return { data: (rows[0] ?? null) as T, error: null };
    }
    return { data: rows as unknown as T, error: null };
  }
}

async function getRpcMeta(fnName: string): Promise<RpcMeta | null> {
  const cache = (globalForPg.__scmRpcMetaCache ??= new Map());
  const cached = cache.get(fnName);
  if (cached) return cached;

  const { rows } = await execWithContext<{
    proretset: boolean;
    rettype: string;
    arg_names: string[] | null;
    arg_types: string[] | null;
  }>(
    { asService: true },
    `SELECT
       p.proretset,
       rt.typname AS rettype,
       p.proargnames AS arg_names,
       ARRAY(
         SELECT t.typname::text -- node-postgres decodes text[] but returns name[] as a string
         FROM unnest(p.proargtypes::oid[]) WITH ORDINALITY AS a(oid, idx)
         JOIN pg_catalog.pg_type t ON t.oid = a.oid
         ORDER BY a.idx
       ) AS arg_types
     FROM pg_catalog.pg_proc p
     JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     JOIN pg_catalog.pg_type rt ON rt.oid = p.prorettype
     WHERE n.nspname = 'public' AND p.proname = $1
     LIMIT 1`,
    [fnName]
  );

  if (rows.length === 0) return null;
  const row = rows[0];
  const meta: RpcMeta = {
    retset: row.proretset,
    isVoid: row.rettype === "void",
    paramNames: row.arg_names ?? [],
    paramTypes: row.arg_types ?? [],
  };
  cache.set(fnName, meta);
  return meta;
}

class NeonRpcBuilder<T = any> implements PromiseLike<QueryResult<T>> {
  private readonly fnName: string;
  private readonly args: Record<string, unknown>;
  private readonly ctx: ExecutionContext;
  private limitCount: number | null = null;
  private offsetCount: number | null = null;
  private singleMode: "none" | "single" | "maybeSingle" = "none";

  constructor(fnName: string, args: Record<string, unknown>, ctx: ExecutionContext) {
    assertIdent(fnName);
    this.fnName = fnName;
    this.args = args;
    this.ctx = ctx;
  }

  range(from: number, to: number) {
    this.offsetCount = Math.max(0, from);
    this.limitCount = Math.max(0, to - from + 1);
    return this;
  }

  single<R = any>(): NeonRpcBuilder<R> {
    this.singleMode = "single";
    return this as unknown as NeonRpcBuilder<R>;
  }

  maybeSingle<R = any>(): NeonRpcBuilder<R | null> {
    this.singleMode = "maybeSingle";
    return this as unknown as NeonRpcBuilder<R | null>;
  }

  then<TResult1 = QueryResult<T>, TResult2 = never>(
    onfulfilled?: ((value: QueryResult<T>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private async execute(): Promise<QueryResult<T>> {
    try {
      const meta = await getRpcMeta(this.fnName);
      if (!meta) {
        return {
          data: null,
          error: { code: "PGRST202", message: `Database function ${this.fnName} is not available.` },
        };
      }

      const params: unknown[] = [];
      const argAssignments: string[] = [];

      for (const [key, rawVal] of Object.entries(this.args)) {
        const paramIdent = assertIdent(key);
        const paramIdx = meta.paramNames.indexOf(key);
        const sqlType = paramIdx >= 0 ? meta.paramTypes[paramIdx] : undefined;
        let value = rawVal === undefined ? null : rawVal;

        if ((sqlType === "jsonb" || sqlType === "json") && value !== null && typeof value !== "string") {
          value = JSON.stringify(value);
        }

        params.push(value);
        const cast = sqlType === "jsonb" ? "::jsonb" : sqlType === "json" ? "::json" : "";
        argAssignments.push(`${paramIdent} => $${params.length}${cast}`);
      }

      const callSql = `public.${assertIdent(this.fnName)}(${argAssignments.join(", ")})`;

      if (meta.retset) {
        let extra = "";
        if (this.limitCount !== null) {
          params.push(this.limitCount);
          extra += ` LIMIT $${params.length}`;
        }
        if (this.offsetCount !== null) {
          params.push(this.offsetCount);
          extra += ` OFFSET $${params.length}`;
        }
        const { rows } = await execWithContext(this.ctx, `SELECT * FROM ${callSql}${extra}`, params);
        if (this.singleMode === "single") {
          if (rows.length !== 1) return { data: null, error: { code: "PGRST116", message: "Row not found." } };
          return { data: rows[0] as T, error: null };
        }
        if (this.singleMode === "maybeSingle") {
          return { data: (rows[0] ?? null) as T, error: null };
        }
        return { data: rows as unknown as T, error: null };
      }

      const { rows } = await execWithContext<{ result: unknown }>(
        this.ctx,
        `SELECT ${callSql} AS result`,
        params
      );
      const result = meta.isVoid ? null : rows[0]?.result ?? null;
      return { data: result as T, error: null };
    } catch (err) {
      return { data: null, error: toDbError(err) };
    }
  }
}

export class NeonStorageBucket {
  private readonly bucketId: string;
  private readonly ctx: ExecutionContext;

  constructor(bucketId: string, ctx: ExecutionContext) {
    this.bucketId = bucketId;
    this.ctx = ctx;
  }

  async upload(
    path: string,
    bytes: Uint8Array | Buffer,
    options: { contentType?: string; upsert?: boolean } = {}
  ): Promise<{ error: DbError | null }> {
    try {
      const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
      const conflictSql = options.upsert
        ? " ON CONFLICT (bucket_id, name) DO UPDATE SET content = EXCLUDED.content, content_type = EXCLUDED.content_type, updated_at = now()"
        : "";
      await execWithContext(
        this.ctx,
        `INSERT INTO storage.objects(bucket_id, name, content, content_type) VALUES($1, $2, $3, $4)${conflictSql}`,
        [this.bucketId, path, buf, options.contentType || "application/octet-stream"]
      );
      return { error: null };
    } catch (err) {
      return { error: toDbError(err) };
    }
  }

  async download(path: string): Promise<{
    data: { type: string; size: number; arrayBuffer: () => Promise<ArrayBuffer>; buffer: Buffer } | null;
    error: DbError | null;
  }> {
    try {
      const { rows } = await execWithContext<{ content: Buffer | null; content_type: string | null }>(
        this.ctx,
        `SELECT content, content_type FROM storage.objects WHERE bucket_id = $1 AND name = $2 LIMIT 1`,
        [this.bucketId, path]
      );
      const row = rows[0];
      if (!row?.content) {
        return { data: null, error: { message: "File not found." } };
      }
      const buffer = Buffer.isBuffer(row.content) ? row.content : Buffer.from(row.content);
      return {
        data: {
          type: row.content_type || "application/octet-stream",
          size: buffer.length,
          buffer,
          arrayBuffer: async () =>
            buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer,
        },
        error: null,
      };
    } catch (err) {
      return { data: null, error: toDbError(err) };
    }
  }

  async remove(paths: string[]): Promise<{ error: DbError | null }> {
    if (!paths.length) return { error: null };
    try {
      const params: unknown[] = [this.bucketId, ...paths];
      const placeholders = paths.map((_, idx) => `$${idx + 2}`).join(", ");
      await execWithContext(
        this.ctx,
        `DELETE FROM storage.objects WHERE bucket_id = $1 AND name IN (${placeholders})`,
        params
      );
      return { error: null };
    } catch (err) {
      return { error: toDbError(err) };
    }
  }
}

export class NeonDataClient {
  protected readonly ctx: ExecutionContext;

  constructor(ctx: ExecutionContext) {
    this.ctx = ctx;
  }

  from<T = any[]>(table: string): NeonTableBuilder<T> {
    return new NeonTableBuilder<T>(table, this.ctx);
  }

  async batchSelect<T = any[]>(builders: NeonTableBuilder<T>[]): Promise<Array<QueryResult<T>>> {
    if (builders.length === 0) return [];
    try {
      const statements = builders.map(b => b.toSelectStatement());
      const results = await execBatchWithContext(this.ctx, statements);
      return builders.map((b, idx) => b.applyRows(results[idx]?.rows ?? []));
    } catch {
      return Promise.all(builders.map(b => b));
    }
  }

  rpc<T = any>(fnName: string, args: Record<string, unknown> = {}): NeonRpcBuilder<T> {
    return new NeonRpcBuilder<T>(fnName, args, this.ctx);
  }

  storage = {
    from: (bucketId: string) => new NeonStorageBucket(bucketId, this.ctx),
  };
}
