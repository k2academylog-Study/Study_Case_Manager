import "server-only";
import crypto from "node:crypto";
import { getPool } from "../neon-client";
import { dateKey } from "../metrics";
import { getAiConfig } from "./config";
import {
  ASSISTANT_ANSWER_JSON_SCHEMA,
  ASSISTANT_PLAN_JSON_SCHEMA,
  ANALYSIS_ANSWER_JSON_SCHEMA,
  AnalysisAnswerSchema,
  AssistantAnswerSchema,
  AssistantPlanSchema,
  FiltersSchema,
  type AnalyzeInput,
  type AssistantPlan,
  type AssistantQueryInput,
  type InterventionInput,
} from "./schemas";
import { ASSISTANT_ANSWER_PROMPT, ASSISTANT_PLAN_PROMPT, modelCall, PERFORMANCE_PROMPT, ProviderRequestError } from "./model";
import { AiToolError, BUNDLE_METRICS, calculatePerformance, loadBundle, runTool, toolFilters, type AiActor } from "./tools";

export const PSYCHOLOGY_QUERY_PATTERN = new RegExp(
  "\\b(psycholog\\w*|counsell?\\w*|stress[\\s_-]*(level|score|assessment|rating|track\\w*|trend|history|note\\w*)|" +
    "mental[\\s_-]*health|therap\\w*|psychiatr\\w*|clinical[\\s_-]*diagnos\\w*|" +
    "emotional[\\s_-]*well[- ]?being|learning[\\s_-]*attitude|attention[\\s_-]*and[\\s_-]*concentration|" +
    "social[\\s_-]*behaviou?r|personality[\\s_-]*development|academic[\\s_-]*psychology|" +
    "support[\\s_-]*and[\\s_-]*intervention|guidance[\\s_-]*report\\w*)\\b",
  "i"
);

export function isPsychologyRelatedQuery(text: string | null | undefined): boolean {
  return Boolean(text && PSYCHOLOGY_QUERY_PATTERN.test(text));
}

export class AiWorkflowError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function assertAdmin(actor: AiActor) {
  if (actor.role !== "admin") {
    throw new AiWorkflowError(403, "Administrator access is required.");
  }
}

type RunRow = {
  id: string;
  status: string;
  details: Record<string, any> | null;
};

async function beginRun(actor: AiActor, agent: "performance" | "assistant", requestId: string): Promise<{ run: RunRow; created: boolean }> {
  const cfg = getAiConfig();
  if (!cfg.modelReady) {
    throw new AiWorkflowError(503, cfg.baseUrlError || "Configured AI model is awaiting configuration.");
  }
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock(hashtextextended($1, 21))", [actor.userId]);
    const prev = await client.query<RunRow>(
      "select id, status, details from public.ai_agent_runs where institution_id=$1 and user_id=$2 and agent=$3 and request_id=$4",
      [actor.institutionId, actor.userId, agent, requestId]
    );
    if (prev.rows[0]) {
      await client.query("commit");
      return { run: prev.rows[0], created: false };
    }

    const ruleRes = await client.query<{ ai_enabled: boolean; ai_daily_limit: number }>(
      "select ai_enabled, ai_daily_limit from public.institution_settings where institution_id=$1",
      [actor.institutionId]
    );
    const rule = ruleRes.rows[0];
    if (!rule || !rule.ai_enabled) {
      throw new AiWorkflowError(403, "AI agents are disabled for this institution.");
    }

    if (actor.role === "staff" && agent === "assistant") {
      const perm = await client.query<{ enabled: boolean }>(
        "select enabled from public.role_permissions where institution_id=$1 and role='staff' and permission='academic_assistant'",
        [actor.institutionId]
      );
      if (perm.rows[0] && !perm.rows[0].enabled) {
        throw new AiWorkflowError(403, "The institution has disabled the staff academic assistant.");
      }
    }

    const countRes = await client.query<{ n: number }>(
      "select count(*) as n from public.ai_agent_runs where institution_id=$1 and user_id=$2 and created_at >= now() - interval '1 day'",
      [actor.institutionId, actor.userId]
    );
    if (Number(countRes.rows[0]?.n ?? 0) >= Number(rule.ai_daily_limit ?? 0)) {
      throw new AiWorkflowError(429, "The institution’s daily AI request limit has been reached.");
    }

    const inserted = await client.query<RunRow>(
      "insert into public.ai_agent_runs(institution_id, user_id, agent, status, request_id) values($1, $2, $3, 'running', $4) returning id, status, details",
      [actor.institutionId, actor.userId, agent, requestId]
    );
    await client.query("commit");
    return { run: inserted.rows[0], created: true };
  } catch (err) {
    await client.query("rollback").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

async function finishRun(
  actor: AiActor,
  runId: string,
  state: "completed" | "failed",
  details: Record<string, unknown>,
  usage: [number, number] = [0, 0],
  tools: Array<{ tool: string; count: number }> = []
) {
  const pool = getPool();
  await pool.query(
    "update public.ai_agent_runs set status=$1, details=$2::jsonb where institution_id=$3 and user_id=$4 and id=$5",
    [state, JSON.stringify(details), actor.institutionId, actor.userId, runId]
  );

  if (usage[0] > 0 || usage[1] > 0) {
    const cfg = getAiConfig();
    const cost = (usage[0] * cfg.inputUsdPerMillion + usage[1] * cfg.outputUsdPerMillion) / 1_000_000;
    await pool.query(
      "insert into public.ai_usage_logs(institution_id, run_id, user_id, model, input_tokens, output_tokens, estimated_usd) values($1, $2, $3, $4, $5, $6, $7)",
      [actor.institutionId, runId, actor.userId, cfg.configuredModel, usage[0], usage[1], cost]
    );
  }

  if (tools.length > 0) {
    await pool.query(
      "insert into public.ai_tool_execution_logs(institution_id, run_id, tool, result_count, status) select $1, $2, t, c, 'completed' from unnest($3::text[], $4::int[]) as u(t, c)",
      [actor.institutionId, runId, tools.map(t => t.tool), tools.map(t => t.count)]
    );
  }
}

export async function runPerformanceWorkflow(actor: AiActor, input: AnalyzeInput) {
  assertAdmin(actor);
  const { run, created } = await beginRun(actor, "performance", input.request_id);
  const pool = getPool();

  if (!created) {
    if (run.status === "completed" && run.details?.result_id) {
      const saved = await pool.query<{ id: string; result: Record<string, unknown> }>(
        "select id, result from public.ai_analysis_results where id=$1 and institution_id=$2",
        [run.details.result_id, actor.institutionId]
      );
      if (saved.rows[0]) {
        return {
          run_id: run.id,
          status: run.status,
          details: run.details,
          result: { id: String(saved.rows[0].id), ...(saved.rows[0].result ?? {}) },
        };
      }
    }
    return { run_id: run.id, status: run.status, details: run.details };
  }

  const usage: [number, number] = [0, 0];
  try {
    const { request_id: _rid, ...filterFields } = input;
    const filters = FiltersSchema.parse(filterFields);
    const bundle = await loadBundle(
      actor,
      filters,
      new Set([...BUNDLE_METRICS, "academic_interventions", "generated_reports"])
    );
    if (bundle.students.length > 150) {
      throw new AiWorkflowError(422, "Choose a cohort of 150 students or fewer for an AI analysis.");
    }

    const evidence = calculatePerformance(bundle);
    const scope = { from: bundle.from, to: bundle.to };
    const flaggedEntries = Object.entries(evidence).filter(([, value]) => value.flags.length > 0);
    const findingBatches: Array<{
      student_id: string;
      summary: string;
      recommendations: string[];
      evidence_keys: string[];
    }> = [];

    for (let i = 0; i < flaggedEntries.length; i += 12) {
      const slice = flaggedEntries.slice(i, i + 12);
      const batchPayload = Object.fromEntries(slice);
      const answer = await modelCall(
        "AnalysisAnswer",
        AnalysisAnswerSchema,
        ANALYSIS_ANSWER_JSON_SCHEMA,
        PERFORMANCE_PROMPT,
        { period: scope, verified_evidence: batchPayload },
        usage
      );

      const flagNames = new Set([
        "low_attendance",
        "low_assessment_average",
        "assessment_decline",
        "pending_assignments",
        "consecutive_absences",
      ]);
      const keyAliases: Record<string, string> = {
        attendance_rate: "attendance",
        assessment_average: "average_assessment",
        consecutive_absences: "consecutive_missed_sessions",
      };
      const normalizeEvidenceKeys = (rawKeys: string[], studentEvidence: Record<string, unknown>, sid: string): string[] => {
        const resolved: string[] = [];
        const addKey = (candidate: string) => {
          if (
            candidate in studentEvidence &&
            studentEvidence[candidate] !== null &&
            studentEvidence[candidate] !== undefined &&
            !resolved.includes(candidate)
          ) {
            resolved.push(candidate);
          }
        };
        for (const raw of rawKeys) {
          const trimmed = String(raw ?? "").trim();
          if (!trimmed) continue;
          const stripped = trimmed
            .replace(/^verified_evidence\./, "")
            .replace(new RegExp(`^${sid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.`), "");
          const topKey = stripped.split(".")[0];
          if (trimmed in studentEvidence) {
            addKey(trimmed);
          } else if (topKey in studentEvidence) {
            addKey(topKey);
          } else if (flagNames.has(topKey) || stripped.startsWith("flags.")) {
            addKey("flags");
          } else if (keyAliases[topKey]) {
            addKey(keyAliases[topKey]);
          }
        }
        if (resolved.length === 0 && "flags" in studentEvidence) {
          resolved.push("flags");
        }
        return resolved.slice(0, 12);
      };

      const seen = new Set<string>();
      for (const finding of answer.findings) {
        const sid = String(finding.student_id);
        const studentEvidence = batchPayload[sid] as Record<string, unknown> | undefined;
        if (!studentEvidence || seen.has(sid)) {
          throw new Error("AI returned an unsupported evidence reference.");
        }
        const normalizedKeys = normalizeEvidenceKeys(finding.evidence_keys, studentEvidence, sid);
        if (normalizedKeys.length === 0) {
          throw new Error("AI returned an unsupported evidence reference.");
        }
        seen.add(sid);
        findingBatches.push({
          ...finding,
          evidence_keys: normalizedKeys,
        });
      }

      for (const sid of Object.keys(batchPayload)) {
        if (!seen.has(sid)) {
          findingBatches.push({
            student_id: sid,
            summary: "The verified indicators meet one or more configured review thresholds.",
            recommendations: ["Review the flagged records and decide whether follow-up is appropriate."],
            evidence_keys: ["flags"],
          });
        }
      }
    }

    const evidenceValues = Object.values(evidence);
    const attVals = evidenceValues.map(v => v.attendance).filter((v): v is number => v !== null);
    const scoreVals = evidenceValues.map(v => v.average_assessment).filter((v): v is number => v !== null);
    const meanVal = (vals: number[]) => (vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null);

    const unobserved: string[] = [];
    if (attVals.length === 0) unobserved.push("Eligible attendance");
    if (scoreVals.length === 0) unobserved.push("Finalized assessments");
    if (evidenceValues.length === 0) unobserved.push("No eligible students");

    const resultPayload = {
      analyzed: evidenceValues.length,
      average_attendance: meanVal(attVals),
      average_assessment: meanVal(scoreVals),
      findings: findingBatches,
      missing: unobserved,
      evidence,
      period: scope,
    };

    const insertedRes = await pool.query<{ id: string }>(
      "insert into public.ai_analysis_results(institution_id, run_id, filters, result) values($1, $2, $3::jsonb, $4::jsonb) returning id",
      [actor.institutionId, run.id, JSON.stringify(filters), JSON.stringify(resultPayload)]
    );
    const analysisId = String(insertedRes.rows[0].id);

    for (const [sid, indicators] of Object.entries(evidence)) {
      await pool.query(
        "insert into public.ai_analysis_evidence(institution_id, analysis_id, evidence_key, value) values($1, $2, $3, $4::jsonb)",
        [actor.institutionId, analysisId, sid, JSON.stringify(indicators)]
      );
    }

    await finishRun(
      actor,
      run.id,
      "completed",
      { result_id: analysisId },
      usage,
      [{ tool: "verified_academic_metrics", count: resultPayload.analyzed }]
    );

    return {
      run_id: run.id,
      status: "completed",
      details: { result_id: analysisId },
      result: { id: analysisId, ...resultPayload },
    };
  } catch (err) {
    const status = err instanceof AiToolError ? err.status : err instanceof AiWorkflowError ? err.status : err instanceof ProviderRequestError ? 502 : 500;
    const message = err instanceof Error ? err.message : "Performance analysis failed.";
    await finishRun(actor, run.id, "failed", { error: message }, usage).catch(() => undefined);
    throw new AiWorkflowError(status, message);
  }
}

async function computeAccessScope(actor: AiActor): Promise<string> {
  const parts = [actor.institutionId, actor.role];
  if (actor.role === "staff" && actor.staffId) {
    const pool = getPool();
    const { rows } = await pool.query<{ id: string; batch_id: string; subject_id: string }>(
      "select id, batch_id, subject_id from public.staff_assignments where institution_id=$1 and staff_id=$2 and active order by id",
      [actor.institutionId, actor.staffId]
    );
    for (const r of rows) {
      parts.push(`${r.id}:${r.batch_id}:${r.subject_id}`);
    }
  }
  return crypto.createHash("sha256").update(parts.join("|")).digest("hex");
}

export async function getConversation(actor: AiActor, conversationId: string) {
  const pool = getPool();
  const scope = await computeAccessScope(actor);
  const convRes = await pool.query<{ id: string; title: string; summary: string | null }>(
    "select id, title, summary from public.ai_conversations where id=$1 and user_id=$2 and institution_id=$3 and access_scope=$4",
    [conversationId, actor.userId, actor.institutionId, scope]
  );
  const conv = convRes.rows[0];
  if (!conv) throw new AiWorkflowError(404, "Conversation not found.");

  const msgRes = await pool.query<{ id: string; role: string; body: string; sources: Record<string, unknown> | null }>(
    `select id, role, body, sources from (
      select id, role, body, sources, created_at from public.ai_messages
      where conversation_id=$1 and institution_id=$2
      order by created_at desc, id desc limit 100
    ) recent order by created_at asc, id asc`,
    [conversationId, actor.institutionId]
  );

  return {
    id: conv.id,
    title: conv.title,
    summary: conv.summary,
    messages: msgRes.rows.map(m => ({
      id: m.id,
      role: m.role,
      body: m.body,
      ...(m.sources ?? {}),
    })),
  };
}

export async function getConversations(actor: AiActor, limit = 50, offset = 0) {
  const pool = getPool();
  const scope = await computeAccessScope(actor);
  const safeLimit = Math.min(100, Math.max(1, limit));
  const safeOffset = Math.min(1000, Math.max(0, offset));
  const { rows } = await pool.query(
    "select id, title, created_at from public.ai_conversations where institution_id=$1 and user_id=$2 and access_scope=$3 order by created_at desc, id desc limit $4 offset $5",
    [actor.institutionId, actor.userId, scope, safeLimit, safeOffset]
  );
  return { items: rows };
}

export async function runAssistantWorkflow(actor: AiActor, input: AssistantQueryInput) {
  const { run, created } = await beginRun(actor, "assistant", input.request_id);
  const pool = getPool();

  if (!created) {
    if (run.status === "completed" && run.details?.conversation_id) {
      await getConversation(actor, String(run.details.conversation_id));
      return run.details;
    }
    throw new AiWorkflowError(409, "This question is already processing or failed. Start a new request to retry.");
  }

  const usage: [number, number] = [0, 0];
  try {
    const past = input.conversation_id ? await getConversation(actor, input.conversation_id) : null;
    const history = (past?.messages ?? []).slice(-8).map(m => ({
      role: m.role,
      body: String(m.body ?? "").slice(0, 1200),
    }));

    const saveTurn = async (answerPayload: {
      body: string;
      sources: Array<{ tool: string; count: number }>;
      datasets: Array<{ tool: string; count: number; records: unknown[] }>;
      links: Array<{ path: string; label: string }>;
      follow_up: string[] | null;
    }) => {
      const scope = await computeAccessScope(actor);
      let convId = input.conversation_id ?? "";
      let title = past?.title ?? "";

      if (!convId) {
        title = input.question.trim().split(/\r?\n/)[0].slice(0, 90) || "Academic question";
        const convRes = await pool.query<{ id: string }>(
          "insert into public.ai_conversations(institution_id, user_id, title, access_scope) values($1, $2, $3, $4) returning id",
          [actor.institutionId, actor.userId, title, scope]
        );
        convId = String(convRes.rows[0].id);
      }

      await pool.query(
        "insert into public.ai_messages(institution_id, conversation_id, role, body) values($1, $2, 'user', $3)",
        [actor.institutionId, convId, input.question]
      );
      const msgRes = await pool.query<{ id: string }>(
        "insert into public.ai_messages(institution_id, conversation_id, role, body, sources, created_at) values($1, $2, 'assistant', $3, $4::jsonb, clock_timestamp()) returning id",
        [
          actor.institutionId,
          convId,
          answerPayload.body,
          JSON.stringify({
            sources: answerPayload.sources,
            links: answerPayload.links,
            follow_up: answerPayload.follow_up,
            datasets: answerPayload.datasets,
          }),
        ]
      );

      if ((past?.messages ?? []).length >= 12) {
        const summaryText =
          "Earlier topics: " +
          (past?.messages ?? [])
            .slice(0, -8)
            .filter(r => r.role === "user")
            .map(r => String(r.body ?? "").slice(0, 180))
            .join(" | ");
        await pool.query("update public.ai_conversations set summary=$1 where id=$2 and institution_id=$3", [
          summaryText.slice(0, 2000),
          convId,
          actor.institutionId,
        ]);
      }

      return {
        conversation_id: convId,
        title,
        message: { id: String(msgRes.rows[0].id), role: "assistant", ...answerPayload },
      };
    };

    if (isPsychologyRelatedQuery(input.question)) {
      const refusal = {
        body: "There is no relevant answer.",
        sources: [] as Array<{ tool: string; count: number }>,
        datasets: [] as Array<{ tool: string; count: number; records: unknown[] }>,
        links: [] as Array<{ path: string; label: string }>,
        follow_up: null,
      };
      const out = await saveTurn(refusal);
      await finishRun(actor, run.id, "completed", out, usage, []);
      return out;
    }

    const tzRes = await pool.query<{ timezone: string | null }>(
      "select timezone from public.institution_settings where institution_id=$1",
      [actor.institutionId]
    );
    const today = dateKey(new Date(), String(tzRes.rows[0]?.timezone || "Asia/Kolkata"));

    const plan: AssistantPlan = await modelCall(
      "AssistantPlan",
      AssistantPlanSchema,
      ASSISTANT_PLAN_JSON_SCHEMA,
      ASSISTANT_PLAN_PROMPT,
      {
        question: input.question,
        history,
        summary: past?.summary ?? null,
        role: actor.role,
        today,
      },
      usage
    );

    const sources: Array<{
      tool: string;
      count: number;
      records: Array<Record<string, unknown>>;
      truncated?: boolean;
      period?: [string, string];
      limitation?: string;
    }> = [];

    for (const item of plan.tools) {
      try {
        sources.push(await runTool(actor, item));
      } catch (err) {
        if (err instanceof AiToolError && (err.status === 404 || err.status === 422)) {
          sources.push({ tool: item.tool, count: 0, records: [], limitation: err.message });
        } else {
          throw err;
        }
      }
    }

    let handoff: { note?: string; links?: Array<{ path: string; label: string }> } = {};
    if (plan.handoff !== "none") {
      if (actor.role !== "admin") {
        handoff = { note: "Creating reports, analyses and drafts requires administrator access." };
      } else {
        const firstTool = plan.tools[0];
        const scopeFilters = firstTool ? await toolFilters(actor, firstTool).catch(() => ({})) : {};
        const sf = scopeFilters as Record<string, string | null | undefined>;
        if (plan.handoff === "performance") {
          handoff = {
            note: "Open the Student Performance Analysis workspace to review and run this cohort analysis.",
            links: [{ path: "/ai/student-performance", label: "Open performance analysis" }],
          };
        } else if (plan.handoff === "communication") {
          let composer = "/ai/communication";
          if (sf.student_id) composer += `?student=${sf.student_id}`;
          else if (sf.staff_id) composer += `?recipient=${sf.staff_id}`;
          handoff = {
            note: "Use the in-app composer to select staff recipients, write the message, and send it to their Notifications inbox.",
            links: [{ path: composer, label: "Open in-app messaging" }],
          };
        } else if (plan.handoff === "student_report" && sf.student_id) {
          handoff = {
            note: "The authorized student report can be previewed and downloaded from the linked page.",
            links: [{ path: `/reports/students/${sf.student_id}`, label: "Open student report" }],
          };
        } else if (["student_report", "staff_report", "class_report"].includes(plan.handoff)) {
          handoff = {
            note: "Select the reporting scope and download a PDF in the report centre.",
            links: [{ path: "/reports", label: "Open report centre" }],
          };
        }
      }
    }

    const answer = await modelCall(
      "AssistantAnswer",
      AssistantAnswerSchema,
      ASSISTANT_ANSWER_JSON_SCHEMA,
      ASSISTANT_ANSWER_PROMPT,
      {
        question: input.question,
        verified_sources: sources,
        handoff: handoff.note ?? null,
      },
      usage
    );

    const formatted = {
      body: answer.body,
      sources: sources.map(s => ({ tool: s.tool, count: s.count })),
      datasets: sources
        .filter(s => s.records.length > 0)
        .map(s => ({ tool: s.tool, count: s.count, records: s.records.slice(0, 12) })),
      links: handoff.links ?? [],
      follow_up: answer.follow_up ?? null,
    };

    const out = await saveTurn(formatted);
    await finishRun(actor, run.id, "completed", out, usage, formatted.sources);
    return out;
  } catch (err) {
    const status =
      err instanceof AiWorkflowError
        ? err.status
        : err instanceof AiToolError
          ? err.status
          : err instanceof ProviderRequestError
            ? 502
            : 502;
    const message = err instanceof Error ? err.message : "The assistant could not verify a response.";
    await finishRun(actor, run.id, "failed", { error: message }, usage).catch(() => undefined);
    throw new AiWorkflowError(status, message);
  }
}

export async function getAnalysisResult(actor: AiActor, id: string) {
  assertAdmin(actor);
  const pool = getPool();
  const { rows } = await pool.query(
    "select id, filters, result, created_at from public.ai_analysis_results where id=$1 and institution_id=$2",
    [id, actor.institutionId]
  );
  if (!rows[0]) throw new AiWorkflowError(404, "Analysis not found.");
  return rows[0];
}

export async function getRunStatus(actor: AiActor, id: string) {
  const pool = getPool();
  const { rows } = await pool.query(
    "select id, agent, status, case when agent='assistant' then null else details end as details, created_at from public.ai_agent_runs where id=$1 and institution_id=$2 and user_id=$3",
    [id, actor.institutionId, actor.userId]
  );
  if (!rows[0]) throw new AiWorkflowError(404, "Agent run not found.");
  return rows[0];
}

export async function getUsageSummary(actor: AiActor) {
  assertAdmin(actor);
  const pool = getPool();
  const { rows } = await pool.query(
    "select count(distinct run_id)::int as requests, coalesce(sum(input_tokens), 0)::int as input_tokens, coalesce(sum(output_tokens), 0)::int as output_tokens, coalesce(sum(estimated_usd), 0)::float as estimated_usd from public.ai_usage_logs where institution_id=$1 and created_at >= now() - interval '30 days'",
    [actor.institutionId]
  );
  return rows[0] ?? { requests: 0, input_tokens: 0, output_tokens: 0, estimated_usd: 0 };
}

export async function writeIntervention(actor: AiActor, payload: InterventionInput, identifier?: string) {
  assertAdmin(actor);
  const pool = getPool();
  const match = await pool.query(
    "select 1 from public.students s join public.staff_assignments a on a.batch_id=s.batch_id and a.active join public.staff t on a.staff_id=t.id and t.active where s.institution_id=$1 and s.id=$2 and t.id=$3",
    [actor.institutionId, payload.student_id, payload.staff_id]
  );
  if (!match.rows[0]) {
    throw new AiWorkflowError(422, "Assign the intervention to an active teacher for this student’s batch.");
  }

  const params = [
    payload.student_id,
    payload.staff_id,
    payload.issue,
    payload.evidence ?? null,
    payload.action,
    payload.target_on,
    payload.followup_on ?? null,
    payload.status,
    payload.outcome ?? null,
    payload.notes ?? null,
    actor.institutionId,
  ];

  const queryRes = identifier
    ? await pool.query(
        `update public.academic_interventions
         set student_id=$1, staff_id=$2, issue=$3, evidence=$4, action=$5, target_on=$6, followup_on=$7, status=$8, outcome=$9, notes=$10
         where institution_id=$11 and id=$12 returning *`,
        [...params, identifier]
      )
    : await pool.query(
        `insert into public.academic_interventions(student_id, staff_id, issue, evidence, action, target_on, followup_on, status, outcome, notes, institution_id)
         values($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning *`,
        params
      );

  if (!queryRes.rows[0]) throw new AiWorkflowError(404, "Intervention not found.");
  return queryRes.rows[0];
}
