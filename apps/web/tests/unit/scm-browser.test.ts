import { afterEach, describe, expect, it, vi } from "vitest";
import { callScmAi, saveScmAcademicCommand, ScmSessionRequiredError } from "../../lib/scm-browser";
import type { Command } from "../../lib/command";

const staffAccountId = "00000000-0000-4000-8000-000000000101";
const attendance: Command = {
  operation: "session",
  session: {
    request_id: "00000000-0000-4000-8000-000000000102",
    date: "2026-12-10",
    duration_minutes: 45,
    status: "completed",
  },
  topics: [],
  subtopics: [],
  roster: [{ student_id: "00000000-0000-4000-8000-000000000103", status: "present" }],
};

afterEach(() => vi.unstubAllGlobals());

function mockFetch() {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("navigator", { onLine: true });
  return fetch;
}

describe("SCM attendance session routing", () => {
  it("sends the save to the staff portal with the account that opened the form", async () => {
    const fetch = mockFetch().mockResolvedValue(Response.json({ id: "saved-attendance" }));
    await expect(saveScmAcademicCommand(attendance, "staff", staffAccountId)).resolves.toEqual({ id: "saved-attendance" });
    expect(fetch.mock.calls[0][0]).toBe("/scm/api/academic?portal=staff");
    expect(new Headers(fetch.mock.calls[0][1]?.headers).get("X-SCM-Account-Id")).toBe(staffAccountId);
    expect(fetch.mock.calls[0][1]?.body).toBe(JSON.stringify(attendance));
  });

  it("retries the same attendance request once after verifying the original staff account", async () => {
    const fetch = mockFetch()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ authenticated: true, userId: staffAccountId }))
      .mockResolvedValueOnce(Response.json({ id: "saved-attendance" }));

    await expect(saveScmAcademicCommand(attendance, "staff", staffAccountId)).resolves.toEqual({ id: "saved-attendance" });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "/scm/api/academic?portal=staff",
      "/scm/api/auth/session?portal=staff",
      "/scm/api/academic?portal=staff",
    ]);
    expect(fetch.mock.calls[2][1]).toEqual(fetch.mock.calls[0][1]);
  });

  it("does not resend attendance if another staff account is signed in", async () => {
    const fetch = mockFetch()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ authenticated: true, userId: "another-account" }));

    await expect(saveScmAcademicCommand(attendance, "staff", staffAccountId)).rejects.toBeInstanceOf(ScmSessionRequiredError);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("Academic Assistant session routing", () => {
  it("loads staff conversations using the staff portal and the account that opened the assistant", async () => {
    const fetch = mockFetch().mockResolvedValue(Response.json({ items: [] }));
    await expect(callScmAi("assistant/conversations?limit=20", "staff", staffAccountId)).resolves.toEqual({ items: [] });
    expect(fetch.mock.calls[0][0]).toBe("/scm/api/ai/assistant/conversations?limit=20&portal=staff");
    expect(new Headers(fetch.mock.calls[0][1]?.headers).get("X-SCM-Account-Id")).toBe(staffAccountId);
  });

  it("retries a staff question after verifying the same account, keeping its original request ID", async () => {
    const body = { request_id: "original-request", question: "What classes am I teaching tomorrow?" };
    const fetch = mockFetch()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ authenticated: true, userId: staffAccountId }))
      .mockResolvedValueOnce(Response.json({ conversation_id: "staff-conversation" }));

    await expect(callScmAi("assistant/chat", "staff", staffAccountId, body)).resolves.toEqual({ conversation_id: "staff-conversation" });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "/scm/api/ai/assistant/chat?portal=staff",
      "/scm/api/auth/session?portal=staff",
      "/scm/api/ai/assistant/chat?portal=staff",
    ]);
    expect(fetch.mock.calls[0][1]?.body).toBe(JSON.stringify(body));
    expect(fetch.mock.calls[2][1]).toEqual(fetch.mock.calls[0][1]);
  });
});
