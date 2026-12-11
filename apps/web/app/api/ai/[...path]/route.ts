import { isScmRequestOrigin } from "@/lib/app-origin";
import { NextResponse, type NextRequest } from "next/server";
import { aiServiceBaseUrl, hasExternalAiService } from "@/lib/ai-service";
import { actor, apiAllowed } from "@/lib/db";
import { resolvePortalFromRequestParts } from "@/lib/portal";
import { checkProviderConnection } from "@/lib/ai/model";
import { AnalyzeSchema, AssistantQuerySchema, InterventionSchema } from "@/lib/ai/schemas";
import { AiToolError, type AiActor } from "@/lib/ai/tools";
import {
  AiWorkflowError,
  getAnalysisResult,
  getConversation,
  getConversations,
  getRunStatus,
  getUsageSummary,
  runAssistantWorkflow,
  runPerformanceWorkflow,
  writeIntervention,
} from "@/lib/ai/workflows";
import { z } from "zod";

export const maxDuration = 120;

const getRoutes = /^(assistant\/conversations(?:\/[\w-]+)?|performance\/results\/[\w-]+|runs\/[\w-]+|integrations|usage)$/;
const postRoutes = /^(assistant\/chat|performance\/analyze|interventions)$/;
const patchRoutes = /^interventions\/[\w-]+$/;

const fail = (message: string, status: number) =>
  NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });

const ok = (payload: unknown, status = 200) =>
  NextResponse.json(payload, { status, headers: { "Cache-Control": "no-store" } });

async function forwardExternal(
  request: NextRequest,
  path: string,
  method: string,
  sessionToken: string,
  body: string | undefined
) {
  const baseUrl = aiServiceBaseUrl();
  if (!baseUrl || !process.env.INTERNAL_API_SECRET) {
    return fail("The AI service is awaiting configuration.", 503);
  }
  try {
    const url = new URL("api/v1/ai/" + path, baseUrl.replace(/\/?$/, "/"));
    url.search = request.nextUrl.search;
    const upstream = await fetch(url, {
      method,
      body,
      headers: {
        Authorization: "Bearer " + sessionToken,
        "Content-Type": "application/json",
        "X-Internal-Secret": process.env.INTERNAL_API_SECRET,
      },
      signal: AbortSignal.timeout(115_000),
      cache: "no-store",
    });
    const response = await upstream.json();
    if (!upstream.ok) {
      return fail(
        typeof response.detail === "string" ? response.detail : "The agent could not complete this request.",
        upstream.status
      );
    }
    return ok(response, upstream.status);
  } catch {
    return fail("The AI service could not be reached.", 502);
  }
}

async function handleNative(request: NextRequest, aiActor: AiActor, path: string, method: string, bodyText?: string) {
  try {
    if (method === "GET") {
      if (path === "integrations") {
        if (aiActor.role !== "admin") return fail("Administrator access is required.", 403);
        const verify = request.nextUrl.searchParams.get("verify") === "true";
        return ok(await checkProviderConnection(verify));
      }
      if (path === "usage") {
        return ok(await getUsageSummary(aiActor));
      }
      if (path === "assistant/conversations") {
        const limit = Number(request.nextUrl.searchParams.get("limit") ?? 50);
        const offset = Number(request.nextUrl.searchParams.get("offset") ?? 0);
        return ok(await getConversations(aiActor, Number.isFinite(limit) ? limit : 50, Number.isFinite(offset) ? offset : 0));
      }
      if (path.startsWith("assistant/conversations/")) {
        const id = z.uuid().safeParse(path.slice("assistant/conversations/".length));
        if (!id.success) return fail("Invalid conversation identifier.", 400);
        return ok(await getConversation(aiActor, id.data));
      }
      if (path.startsWith("performance/results/")) {
        const id = z.uuid().safeParse(path.slice("performance/results/".length));
        if (!id.success) return fail("Invalid analysis identifier.", 400);
        return ok(await getAnalysisResult(aiActor, id.data));
      }
      if (path.startsWith("runs/")) {
        const id = z.uuid().safeParse(path.slice("runs/".length));
        if (!id.success) return fail("Invalid run identifier.", 400);
        return ok(await getRunStatus(aiActor, id.data));
      }
      return fail("This endpoint is unavailable.", 404);
    }

    let jsonBody: unknown = {};
    if (bodyText) {
      try {
        jsonBody = JSON.parse(bodyText);
      } catch {
        return fail("Invalid JSON payload.", 400);
      }
    }

    if (method === "POST") {
      if (path === "performance/analyze") {
        const parsed = AnalyzeSchema.safeParse(jsonBody);
        if (!parsed.success) return fail(parsed.error.issues[0]?.message || "Invalid analysis parameters.", 422);
        return ok(await runPerformanceWorkflow(aiActor, parsed.data), 202);
      }
      if (path === "assistant/chat") {
        const parsed = AssistantQuerySchema.safeParse(jsonBody);
        if (!parsed.success) return fail(parsed.error.issues[0]?.message || "Invalid assistant question.", 422);
        return ok(await runAssistantWorkflow(aiActor, parsed.data), 200);
      }
      if (path === "interventions") {
        const parsed = InterventionSchema.safeParse(jsonBody);
        if (!parsed.success) return fail(parsed.error.issues[0]?.message || "Invalid intervention record.", 422);
        return ok(await writeIntervention(aiActor, parsed.data), 201);
      }
    }

    if (method === "PATCH" && path.startsWith("interventions/")) {
      const id = z.uuid().safeParse(path.slice("interventions/".length));
      if (!id.success) return fail("Invalid intervention identifier.", 400);
      const parsed = InterventionSchema.safeParse(jsonBody);
      if (!parsed.success) return fail(parsed.error.issues[0]?.message || "Invalid intervention record.", 422);
      return ok(await writeIntervention(aiActor, parsed.data, id.data), 200);
    }

    return fail("This endpoint is unavailable.", 404);
  } catch (err) {
    if (err instanceof AiWorkflowError || err instanceof AiToolError) {
      return fail(err.message, err.status);
    }
    return fail("The agent could not complete this request.", 502);
  }
}

async function forward(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const path = (await params).path.join("/");
  const method = request.method;
  const allowed = method === "GET" ? getRoutes : method === "PATCH" ? patchRoutes : postRoutes;
  if (!allowed.test(path)) return fail("This endpoint is unavailable.", 404);
  if (method !== "GET" && !isScmRequestOrigin(request)) return fail("Invalid request origin.", 403);

  const portal = resolvePortalFromRequestParts({ queryPortal: request.nextUrl.searchParams.get("portal") });
  const user = await actor(portal);
  if (!user) return fail("Sign in to continue.", 401);
  const expectedAccountId = request.headers.get("x-scm-account-id");
  if (expectedAccountId && expectedAccountId !== user.userId) {
    return fail("Sign in again with the account that opened this page.", 401);
  }
  if (user.role === "psychologist") {
    return fail("Confidential psychologist accounts do not access AI agent workflows.", 403);
  }
  if (user.role !== "admin" && !path.startsWith("assistant/") && !path.startsWith("runs/")) {
    return fail("Administrator access is required.", 403);
  }

  const quota =
    method !== "GET"
      ? "agent_write"
      : path === "integrations" && request.nextUrl.searchParams.get("verify") === "true"
        ? "provider_check"
        : null;
  if (quota && !(await apiAllowed(user.client, quota))) {
    return fail("Too many AI requests. Try again shortly.", 429);
  }

  const body = method === "GET" ? undefined : await request.text();
  if ((body?.length ?? 0) > 120_000) return fail("Request is too large.", 413);

  if (hasExternalAiService()) {
    const {
      data: { session },
    } = await user.client.auth.getSession();
    if (!session?.access_token) return fail("Your session has expired.", 401);
    return forwardExternal(request, path, method, session.access_token, body);
  }

  const aiActor: AiActor = {
    userId: user.userId,
    institutionId: user.institution_id,
    role: user.role === "admin" ? "admin" : "staff",
    staffId: user.staff_id,
  };
  return handleNative(request, aiActor, path, method, body);
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;

