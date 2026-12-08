import { requiredOrigin, sameConfiguredOrigin } from "../../../packages/deployment/origin";

export function appOrigin() {
  return requiredOrigin(process.env.NEXT_PUBLIC_APP_URL, "NEXT_PUBLIC_APP_URL");
}

export function isScmRequestOrigin(request: Pick<Request, "headers" | "url">) {
  // Preserve direct SCM access as well as requests forwarded by the public site.
  return sameConfiguredOrigin(request, process.env.NEXT_PUBLIC_APP_URL, "NEXT_PUBLIC_APP_URL") ||
    request.headers.get("origin") === new URL(request.url).origin;
}
