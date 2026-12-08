export type Portal = "admin" | "staff";

export function portalFromPath(pathname: string | null | undefined): Portal | undefined {
  if (!pathname) return undefined;
  pathname = stripScmPath(pathname);
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return "admin";
  if (pathname === "/staff" || pathname.startsWith("/staff/")) return "staff";
  return undefined;
}

export function portalCookieName(portal?: Portal): string | undefined {
  if (portal === "admin") return "scm-admin-auth";
  if (portal === "staff") return "scm-staff-auth";
  return undefined;
}

export function resolvePortalFromRequestParts({
  pathname,
  queryPortal,
  headerPortal,
  referer,
  origin,
}: {
  pathname?: string | null;
  queryPortal?: string | null;
  headerPortal?: string | null;
  referer?: string | null;
  origin?: string | null;
}): Portal | undefined {
  const fromPath = portalFromPath(pathname);
  if (fromPath) return fromPath;
  if (queryPortal === "admin" || queryPortal === "staff") return queryPortal;
  if (headerPortal === "admin" || headerPortal === "staff") return headerPortal;
  if (referer) {
    try {
      const refUrl = new URL(referer);
      if (!origin || refUrl.origin === origin) {
        return portalFromPath(refUrl.pathname);
      }
    } catch {}
  }
  return undefined;
}
import { stripScmPath } from "./scm-path";
