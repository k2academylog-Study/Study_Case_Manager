import { scmPath } from "./scm-path";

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
