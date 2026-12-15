import { afterEach, describe, expect, it, vi } from "vitest";
import { staffMessage } from "../../lib/command";
import { getAiConfig, validateOpenaiBaseUrl } from "../../lib/ai/config";
import { checkProviderConnection, modelCall, ProviderRequestError } from "../../lib/ai/model";
import {
  ANALYSIS_ANSWER_JSON_SCHEMA,
  AnalysisAnswerSchema,
  ASSISTANT_PLAN_JSON_SCHEMA,
  AssistantPlanSchema,
} from "../../lib/ai/schemas";
import { calculatePerformance, resolveFilter, type AcademicBundle } from "../../lib/ai/tools";
import {
  isPsychologyRelatedQuery,
  runAssistantWorkflow,
  runPerformanceWorkflow,
} from "../../lib/ai/workflows";
import { aiBackendConfigured, aiServiceBaseUrl, hasExternalAiService } from "../../lib/ai-service";

const { poolQuery, poolConnect, clientQuery, clientRelease } = vi.hoisted(() => {
  const clientQuery = vi.fn();
  const clientRelease = vi.fn();
  const poolQuery = vi.fn();
  const poolConnect = vi.fn(async () => ({ query: clientQuery, release: clientRelease }));
  return { poolQuery, poolConnect, clientQuery, clientRelease };
});

vi.mock("server-only", () => ({}));
vi.mock("pg", async importOriginal => ({
  ...(await importOriginal<typeof import("pg")>()),
  Pool: class {
    query = poolQuery;
    connect = poolConnect;
  },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  poolQuery.mockReset();
  poolConnect.mockClear();
  clientQuery.mockReset();
  clientRelease.mockClear();
});

describe("Native Cloudflare AI backend", () => {
  it("detects native OpenAI configuration without requiring external FastAPI or Vercel", () => {
    vi.stubEnv("DATABASE_URL", "postgresql://user:pass@ep-test.neon.tech/neondb?sslmode=require");
    vi.stubEnv("OPENAI_API_KEY", "sk-test-12345");
    vi.stubEnv("OPENAI_BASE_URL", "https://aicredits.in/v1");
    vi.stubEnv("OPENAI_MODEL", "gpt-4o-mini");

    expect(aiServiceBaseUrl()).toBeUndefined();
    expect(hasExternalAiService()).toBe(false);
    expect(aiBackendConfigured()).toBe(true);
    const cfg = getAiConfig();
    expect(cfg.modelReady).toBe(true);
    expect(cfg.configuredModel).toBe("gpt-4o-mini");
    expect(cfg.resolvedOpenaiBaseUrl).toBe("https://aicredits.in/v1");
  });

  it("rejects insecure HTTP or credentialed OPENAI_BASE_URL in production", () => {
    expect(() =>
      validateOpenaiBaseUrl("http://aicredits.in/v1", { isProduction: true, allowHttpLocalhost: false })
    ).toThrow(/HTTPS is required/);
    expect(() =>
      validateOpenaiBaseUrl("https://user:pass@aicredits.in/v1", { isProduction: true, allowHttpLocalhost: false })
    ).toThrow(/embedded credentials/);
  });

  it("verifies GPT-4o mini provider connectivity and tool calling cleanly", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-test-12345");
    vi.stubEnv("OPENAI_BASE_URL", "https://aicredits.in/v1");
    vi.stubEnv("OPENAI_MODEL", "gpt-4o-mini");

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  tool_calls: [{ function: { name: "health_check_probe", arguments: '{"ok":true}' } }],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const status = await checkProviderConnection(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(status.connection_status).toBe("connected");
    expect(status.model_available).toBe(true);
    expect(status.tool_calling_supported).toBe(true);
    expect(status.structured_output_supported).toBe(true);
    expect(status.configured_model).toBe("gpt-4o-mini");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "bad key" } }), { status: 401 }))
    );
    const failed = await checkProviderConnection(true);
    expect(failed.connection_status).toBe("error");
    expect(failed.error_code).toBe("invalid_api_key");
  });

  it("falls back to json_schema when tool_calls are empty and tracks token usage", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-test-12345");
    vi.stubEnv("OPENAI_MODEL", "gpt-4o-mini");

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "Plain text without tool call" } }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"tools":[],"handoff":"none"}' } }],
            usage: { prompt_tokens: 20, completion_tokens: 8 },
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const usage: [number, number] = [0, 0];
    const plan = await modelCall(
      "AssistantPlan",
      AssistantPlanSchema,
      ASSISTANT_PLAN_JSON_SCHEMA,
      "Plan tools",
      { question: "hello" },
      usage
    );
    expect(plan).toEqual({ tools: [], handoff: "none" });
    expect(usage).toEqual([30, 13]);

    // Regression: gpt-4o-mini / gateways occasionally emit schema hint keys like maxItems: 5 or empty date strings.
    const quirkFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.tools[0].function.strict).toBe(true);
      expect(JSON.stringify(body.tools[0].function.parameters)).not.toContain("maxItems");
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                tool_calls: [
                  {
                    function: {
                      name: "AssistantPlan",
                      arguments: JSON.stringify({
                        maxItems: 5,
                        tools: [
                          {
                            tool: "attendance",
                            student_name: "",
                            class_name: null,
                            batch_name: null,
                            subject_name: null,
                            from_date: "",
                            to_date: "2026-12-09",
                            threshold: "75",
                          },
                        ],
                        handoff: "none",
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    });
    vi.stubGlobal("fetch", quirkFetch);
    const strippedPlan = await modelCall(
      "AssistantPlan",
      AssistantPlanSchema,
      ASSISTANT_PLAN_JSON_SCHEMA,
      "Plan tools",
      { question: "attendance" },
      [0, 0]
    );
    expect(strippedPlan).toEqual({
      tools: [
        {
          tool: "attendance",
          student_name: null,
          class_name: null,
          batch_name: null,
          subject_name: null,
          from_date: null,
          to_date: "2026-12-09",
          threshold: 75,
        },
      ],
      handoff: "none",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: "invalid" } }] }), { status: 200 }))
    );
    await expect(
      modelCall("AnalysisAnswer", AnalysisAnswerSchema, ANALYSIS_ANSWER_JSON_SCHEMA, "Analyze", {}, [0, 0])
    ).rejects.toBeInstanceOf(ProviderRequestError);
  });

  it("computes performance indicators and executes Agent 1 (Performance Analysis) end-to-end", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://user:pass@ep-test.neon.tech/neondb?sslmode=require");
    vi.stubEnv("OPENAI_API_KEY", "sk-test-12345");
    vi.stubEnv("OPENAI_MODEL", "gpt-4o-mini");

    const instId = "00000000-0000-4000-8000-000000000001";
    const userId = "00000000-0000-4000-8000-000000000002";
    const runId = "00000000-0000-4000-8000-000000000003";
    const reqId = "00000000-0000-4000-8000-000000000004";
    const studentId = "00000000-0000-4000-8000-000000000500";
    const batchId = "00000000-0000-4000-8000-000000000200";
    const asgnId = "00000000-0000-4000-8000-000000000400";
    const analysisId = "00000000-0000-4000-8000-000000000700";

    const bundle: AcademicBundle = {
      settings: { attendance_threshold: 75, assessment_threshold: 50, decline_threshold: 15, pending_threshold: 1, consecutive_absences: 2 },
      timezone: "Asia/Kolkata",
      today: "2026-12-09",
      from: "2026-10-10",
      to: "2026-12-09",
      staff: [{ id: "st-1", name: "Priya", active: true }],
      classes: [{ id: "cl-1", name: "Class 10" }],
      batches: [{ id: batchId, name: "Batch A", class_id: "cl-1" }],
      subjects: [{ id: "sub-1", name: "Math" }],
      staff_assignments: [{ id: asgnId, staff_id: "st-1", batch_id: batchId, subject_id: "sub-1", active: true }],
      students: [{ id: studentId, name: "Aarav", batch_id: batchId, active: true }],
      student_enrollments: [{ student_id: studentId, batch_id: batchId, starts_on: "2026-06-01", ends_on: null }],
      class_sessions: [
        { id: "cs-1", date: "2026-12-01", staff_assignment_id: asgnId, duration_minutes: 60 },
        { id: "cs-2", date: "2026-12-02", staff_assignment_id: asgnId, duration_minutes: 60 },
      ],
      attendance_records: [
        { student_id: studentId, session_id: "cs-1", status: "absent" },
        { student_id: studentId, session_id: "cs-2", status: "absent" },
      ],
      assessments: [{ id: "ex-1", staff_assignment_id: asgnId, assessment_on: "2026-12-03", max_marks: 100 }],
      assessment_scores: [{ assessment_id: "ex-1", student_id: studentId, status: "evaluated", marks: 40 }],
      assignments: [{ id: "hw-1", staff_assignment_id: asgnId, assigned_on: "2026-12-01", due_on: "2026-12-05" }],
      assignment_submissions: [],
    };
    const perf = calculatePerformance(bundle);
    expect(perf[studentId].flags).toEqual([
      "low_attendance",
      "low_assessment_average",
      "pending_assignments",
      "consecutive_absences",
    ]);
    expect(resolveFilter([{ id: "cl-1", name: "Class 10" }], "10", "class")).toBe("cl-1");

    clientQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("select id, status, details from public.ai_agent_runs")) return { rows: [] };
      if (sql.includes("from public.institution_settings")) return { rows: [{ ai_enabled: true, ai_daily_limit: 50 }] };
      if (sql.includes("select count(*) as n from public.ai_agent_runs")) return { rows: [{ n: 0 }] };
      if (sql.includes("insert into public.ai_agent_runs")) return { rows: [{ id: runId, status: "running", details: null }] };
      return { rows: [] };
    });

    poolQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("from public.institution_settings")) return { rows: [bundle.settings] };
      if (sql.includes('from public."staff"')) return { rows: bundle.staff };
      if (sql.includes('from public."classes"')) return { rows: bundle.classes };
      if (sql.includes('from public."batches"')) return { rows: bundle.batches };
      if (sql.includes('from public."subjects"')) return { rows: bundle.subjects };
      if (sql.includes('from public."staff_assignments"')) return { rows: bundle.staff_assignments };
      if (sql.includes('from public."student_enrollments"')) return { rows: bundle.student_enrollments };
      if (sql.includes('from public."students"')) return { rows: bundle.students };
      if (sql.includes('from public."class_sessions"')) return { rows: bundle.class_sessions };
      if (sql.includes('from public."attendance_records"')) return { rows: bundle.attendance_records };
      if (sql.includes('from public."assessments"')) return { rows: bundle.assessments };
      if (sql.includes('from public."assessment_scores"')) return { rows: bundle.assessment_scores };
      if (sql.includes('from public."assignments"')) return { rows: bundle.assignments };
      if (sql.includes("insert into public.ai_analysis_results")) return { rows: [{ id: analysisId }] };
      return { rows: [] };
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  tool_calls: [
                    {
                      function: {
                        name: "AnalysisAnswer",
                        arguments: JSON.stringify({
                          findings: [
                            {
                              student_id: studentId,
                              summary: "Attendance is 0% across 2 sessions with 40% assessment score.",
                              recommendations: ["Schedule remedial Math review."],
                              evidence_keys: ["verified_evidence.attendance", "low_attendance", "decline_percentage_points", "average_assessment"],
                            },
                          ],
                        }),
                      },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 100, completion_tokens: 50 },
          }),
          { status: 200 }
        )
      )
    );

    const out = await runPerformanceWorkflow(
      { userId, institutionId: instId, role: "admin", staffId: null },
      { request_id: reqId }
    );
    expect(out.status).toBe("completed");
    expect(out.result?.id).toBe(analysisId);
    expect((out.result as { findings: Array<{ evidence_keys: string[] }> }).findings[0].evidence_keys).toEqual([
      "attendance",
      "flags",
      "average_assessment",
    ]);
    expect(poolQuery.mock.calls.some(([sql]) => String(sql).includes("insert into public.ai_usage_logs"))).toBe(true);
  });

  it("enforces psychology exclusion and executes Agent 2 (Academic Assistant)", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://user:pass@ep-test.neon.tech/neondb?sslmode=require");
    vi.stubEnv("OPENAI_API_KEY", "sk-test-12345");
    vi.stubEnv("OPENAI_MODEL", "gpt-4o-mini");

    expect(isPsychologyRelatedQuery("What is the student stress level?")).toBe(true);
    expect(isPsychologyRelatedQuery("Which classes have low attendance?")).toBe(false);

    const instId = "00000000-0000-4000-8000-000000000001";
    const userId = "00000000-0000-4000-8000-000000000002";
    const runId = "00000000-0000-4000-8000-000000000005";
    const convId = "00000000-0000-4000-8000-000000000006";
    const msgId = "00000000-0000-4000-8000-000000000007";

    clientQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("select id, status, details from public.ai_agent_runs")) return { rows: [] };
      if (sql.includes("from public.institution_settings")) return { rows: [{ ai_enabled: true, ai_daily_limit: 50 }] };
      if (sql.includes("select count(*) as n from public.ai_agent_runs")) return { rows: [{ n: 0 }] };
      if (sql.includes("insert into public.ai_agent_runs")) return { rows: [{ id: runId, status: "running", details: null }] };
      return { rows: [] };
    });

    poolQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("insert into public.ai_conversations")) return { rows: [{ id: convId }] };
      if (sql.includes("insert into public.ai_messages") && sql.includes("returning id")) return { rows: [{ id: msgId }] };
      if (sql.includes("from public.institution_settings")) return { rows: [{ timezone: "Asia/Kolkata" }] };
      if (sql.includes('from public."staff"')) return { rows: [{ id: "st-1", name: "Priya", active: true }] };
      if (sql.includes('from public."classes"')) return { rows: [{ id: "cl-1", name: "Class 10" }] };
      if (sql.includes('from public."batches"')) return { rows: [{ id: "b-1", name: "Batch A", class_id: "cl-1" }] };
      if (sql.includes('from public."subjects"')) return { rows: [{ id: "sub-1", name: "Math" }] };
      if (sql.includes('from public."staff_assignments"')) return { rows: [] };
      if (sql.includes('from public."student_enrollments"')) return { rows: [] };
      return { rows: [] };
    });

    // Psychology question must NOT invoke OpenAI
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const blocked = await runAssistantWorkflow(
      { userId, institutionId: instId, role: "admin", staffId: null },
      { request_id: "00000000-0000-4000-8000-000000000008", question: "Show me guidance reports and stress notes" }
    );
    expect(blocked.message.body).toBe("There is no relevant answer.");
    expect(fetchMock).not.toHaveBeenCalled();

    // Academic database question invokes plan -> tool -> answer
    const chatFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  tool_calls: [
                    {
                      function: {
                        name: "AssistantPlan",
                        arguments: JSON.stringify({
                          tools: [
                            {
                              tool: "student_profiles",
                              student_name: null,
                              class_name: null,
                              batch_name: null,
                              subject_name: null,
                              from_date: null,
                              to_date: null,
                              threshold: null,
                            },
                          ],
                          handoff: "none",
                        }),
                      },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 40, completion_tokens: 15 },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  tool_calls: [
                    {
                      function: {
                        name: "AssistantAnswer",
                        arguments: JSON.stringify({
                          body: "Found 0 active student profiles in this empty batch.",
                          source_tools: ["student_profiles"],
                          follow_up: ["Check batch enrollments"],
                        }),
                      },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 55, completion_tokens: 20 },
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal("fetch", chatFetch);

    const chatOut = await runAssistantWorkflow(
      { userId, institutionId: instId, role: "admin", staffId: null },
      { request_id: "00000000-0000-4000-8000-000000000009", question: "List student profiles" }
    );
    expect(chatFetch).toHaveBeenCalledTimes(2);
    expect(chatOut.message.body).toContain("student profiles");
    expect(chatOut.message.sources).toEqual([{ tool: "student_profiles", count: 0 }]);
  });

  it("validates Agent 3 (in-app Teacher Notifications) message payloads cleanly", () => {
    const valid = staffMessage.safeParse({
      audience: "selected_staff",
      staffIds: ["00000000-0000-4000-8000-000000000301"],
      title: "Staff briefing",
      body: "Tomorrow's timetable begins at 08:30 AM.",
      requestId: "00000000-0000-4000-8000-000000000999",
    });
    expect(valid.success).toBe(true);
  });
});
