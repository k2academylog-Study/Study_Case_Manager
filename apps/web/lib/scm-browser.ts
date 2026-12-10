import { scmPath } from "./scm-path";
import type { Command } from "./command";
import type { Portal } from "./portal";

let pendingWrites = 0;
export const getScmPendingWrites = () => pendingWrites;
export async function scmFetch(input: string, init?: RequestInit) {
  const write = !["GET", "HEAD"].includes((init?.method || "GET").toUpperCase());
  if (write && typeof navigator !== "undefined" && !navigator.onLine) throw new Error("An internet connection is required to save changes.");
  if (write && typeof window !== "undefined") { pendingWrites++; window.dispatchEvent(new Event("scm:pending-writes")); }
  try { return await fetch(scmPath(input), { ...init, cache: "no-store" }); }
  finally { if (write && typeof window !== "undefined") { pendingWrites--; window.dispatchEvent(new Event("scm:pending-writes")); } }
}

export async function scmJson<T = Record<string, unknown>>(
  response: Response,
  fallback = "The server returned an unexpected response."
): Promise<T> {
  const text = await response.text();
  const trimmed = text.trimStart();
  if (!trimmed || trimmed.startsWith("<")) {
    throw new Error(`${fallback} (HTTP ${response.status}). Please refresh and try again.`);
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(`${fallback} (HTTP ${response.status}).`);
  }
}

export class ScmSessionRequiredError extends Error {
  constructor(readonly portal: Portal) {
    super("Your session could not be verified. Sign in again with the same account and retry.");
  }
}

export async function saveScmAcademicCommand(command: Command, portal: Portal, accountId?: string) {
  const url = `/api/academic?portal=${portal}`;
  const headers = new Headers({ "Content-Type": "application/json" });
  if (accountId) headers.set("X-SCM-Account-Id", accountId);
  const request = { method: "POST", headers, body: JSON.stringify(command) };

  let response = await scmFetch(url, request);
  if (response.status === 401 && accountId) {
    const session = await scmFetch(`/api/auth/session?portal=${portal}`);
    if (session.ok) {
      const current = await scmJson<{ authenticated?: boolean; userId?: string }>(session);
      if (current.authenticated && current.userId === accountId) {
        response = await scmFetch(url, request);
      }
    } else if (session.status >= 500) {
      throw new Error("Could not check your session. Try saving again shortly.");
    }
  }

  if (response.status === 401) throw new ScmSessionRequiredError(portal);
  const result = await scmJson<{ error?: string; id?: string; count?: number; saved?: boolean }>(response, "Academic request failed.");
  if (!response.ok) throw new Error(result.error ?? "Academic request failed.");
  return result;
}

export function clearScmUserStorage() {
  for (const name of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = window[name];
      for (let index = storage.length - 1; index >= 0; index--) {
        const key = storage.key(index);
        if (key && (key === "study-case-manager-demo-v1" || key.startsWith("scm_notifications_seen:") || key.startsWith("scm:user:"))) storage.removeItem(key);
      }
    } catch { /* Restricted storage does not prevent server-side logout. */ }
  }
}
