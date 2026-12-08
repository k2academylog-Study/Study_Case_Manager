import { requiredOrigin, sameConfiguredOrigin } from "../../../packages/deployment/origin";

export function websiteOrigin() {
  return requiredOrigin(process.env.WEBSITE_URL, "WEBSITE_URL");
}

export function isWebsiteRequestOrigin(request: Pick<Request, "headers">) {
  return sameConfiguredOrigin(request, process.env.WEBSITE_URL, "WEBSITE_URL");
}
