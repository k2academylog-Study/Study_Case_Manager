import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "../../app/api/ai/[...path]/route";

const { actor, getConversations } = vi.hoisted(() => ({ actor: vi.fn(), getConversations: vi.fn() }));
vi.mock("@/lib/db", () => ({ actor }));
vi.mock("@/lib/portal", () => import("../../lib/portal"));
vi.mock("@/lib/app-origin", () => ({}));
vi.mock("@/lib/ai-service", () => ({ hasExternalAiService: () => false }));
vi.mock("@/lib/ai/model", () => ({}));
vi.mock("@/lib/ai/schemas", () => ({}));
vi.mock("@/lib/ai/tools", () => ({}));
vi.mock("@/lib/ai/workflows", () => ({ getConversations }));

const staffId = "staff-account";
const params = Promise.resolve({ path: ["assistant", "conversations"] });

beforeEach(() => {
  actor.mockReset().mockImplementation(async portal => portal === "staff" ? {
    userId: staffId, institution_id: "academy", staff_id: "teacher", role: "staff",
  } : null);
  getConversations.mockReset().mockResolvedValue({ items: [] });
});

it("uses the staff session without a referrer and loads only that account's conversations", async () => {
  const request = new NextRequest("https://example.test/scm/api/ai/assistant/conversations?portal=staff", {
    headers: { "X-SCM-Account-Id": staffId },
  });
  const response = await GET(request, { params });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ items: [] });
  expect(actor).toHaveBeenCalledWith("staff");
  expect(getConversations).toHaveBeenCalledWith({ userId: staffId, institutionId: "academy", role: "staff", staffId: "teacher" }, 50, 0);
});

it("rejects a request from a tab opened by a different staff account", async () => {
  const request = new NextRequest("https://example.test/scm/api/ai/assistant/conversations?portal=staff", {
    headers: { "X-SCM-Account-Id": "previous-account" },
  });
  const response = await GET(request, { params });
  expect(response.status).toBe(401);
  expect(getConversations).not.toHaveBeenCalled();
});
