import "server-only";
import { getAiConfig } from "./ai/config";
import { configuredOrigin } from "./deployment-origin";

export function aiServiceBaseUrl(): string | undefined {
  const raw = process.env.AI_SERVICE_URL || process.env.AI_BACKEND_URL;
  if (!raw?.trim()) return undefined;
  try {
    const origin = configuredOrigin(raw, "AI_SERVICE_URL");
    const appOrigin = configuredOrigin(process.env.NEXT_PUBLIC_APP_URL, "NEXT_PUBLIC_APP_URL");
    if (!origin || (appOrigin && origin === appOrigin)) return undefined;
    return origin;
  } catch {
    return undefined;
  }
}

export function hasExternalAiService(): boolean {
  return Boolean(aiServiceBaseUrl() && process.env.INTERNAL_API_SECRET?.trim());
}

export function aiBackendConfigured(): boolean {
  if (hasExternalAiService()) return true;
  const cfg = getAiConfig();
  return cfg.modelReady && Boolean(cfg.databaseUrl);
}
