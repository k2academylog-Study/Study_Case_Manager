import "server-only";

const LOCAL_DEV_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);
const LOCAL_DEV_ENVS = new Set(["", "dev", "development", "local", "test"]);

export type AiConfig = {
  appEnv: string;
  nodeEnv: string;
  isProduction: boolean;
  allowHttpLocalhost: boolean;
  databaseUrl: string;
  openaiApiKey: string;
  openaiBaseUrlRaw: string;
  resolvedOpenaiBaseUrl: string | null;
  sanitizedOpenaiBaseUrl: string;
  baseUrlError: string | null;
  configuredModel: string;
  providerType: string;
  apiKeyConfigured: boolean;
  modelReady: boolean;
  timeoutSeconds: number;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
};

export function validateOpenaiBaseUrl(
  rawUrl: string,
  options: { isProduction?: boolean; allowHttpLocalhost?: boolean } = {}
): string | null {
  const cleaned = rawUrl.trim();
  if (!cleaned) return null;
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new Error("Configured OPENAI_BASE_URL is not a valid URL.");
  }
  const scheme = parsed.protocol.toLowerCase();
  if ((scheme !== "http:" && scheme !== "https:") || !parsed.hostname) {
    throw new Error("Configured OPENAI_BASE_URL must be a valid http or https URL with a host.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Configured OPENAI_BASE_URL must not contain embedded credentials.");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("Configured OPENAI_BASE_URL must not contain query parameters or fragments.");
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (scheme === "http:") {
    if (options.isProduction) {
      throw new Error("HTTPS is required for OPENAI_BASE_URL in production.");
    }
    if (!(options.allowHttpLocalhost && LOCAL_DEV_HOSTS.has(hostname))) {
      throw new Error("HTTP OPENAI_BASE_URL is permitted only for explicit local development localhost endpoints.");
    }
  }
  return cleaned.replace(/\/+$/, "");
}

export function sanitizeBaseUrl(rawUrl: string): string {
  const cleaned = rawUrl.trim();
  if (!cleaned) return "";
  try {
    const parsed = new URL(cleaned);
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
      return "Invalid URL";
    }
    const path = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.protocol}//${parsed.host}${path}`;
  } catch {
    return "Invalid URL";
  }
}

function parseNumberEnv(raw: string | undefined, fallback: number, min = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= min ? n : fallback;
}

export function getAiConfig(): AiConfig {
  const appEnv = (process.env.APP_ENV ?? "").trim().toLowerCase();
  const nodeEnv = (process.env.NODE_ENV ?? "").trim().toLowerCase();
  const isProduction = appEnv === "production" || appEnv === "prod" || nodeEnv === "production" || nodeEnv === "prod";
  const allowHttpLocalhost = !isProduction && LOCAL_DEV_ENVS.has(appEnv) && LOCAL_DEV_ENVS.has(nodeEnv);

  const databaseUrl = (process.env.DATABASE_URL ?? "").trim();
  const openaiApiKey = (process.env.OPENAI_API_KEY ?? "").trim();
  const openaiBaseUrlRaw = process.env.OPENAI_BASE_URL ?? "";
  const configuredModel = (process.env.OPENAI_MODEL || "gpt-4o-mini").trim();

  let resolvedOpenaiBaseUrl: string | null = null;
  let baseUrlError: string | null = null;
  try {
    resolvedOpenaiBaseUrl = validateOpenaiBaseUrl(openaiBaseUrlRaw, { isProduction, allowHttpLocalhost });
  } catch (err) {
    baseUrlError = err instanceof Error ? err.message : "Configured OPENAI_BASE_URL is not valid.";
  }

  const apiKeyConfigured = Boolean(openaiApiKey);
  const modelReady = Boolean(apiKeyConfigured && configuredModel && baseUrlError === null);

  return {
    appEnv,
    nodeEnv,
    isProduction,
    allowHttpLocalhost,
    databaseUrl,
    openaiApiKey,
    openaiBaseUrlRaw,
    resolvedOpenaiBaseUrl,
    sanitizedOpenaiBaseUrl: sanitizeBaseUrl(openaiBaseUrlRaw),
    baseUrlError,
    configuredModel,
    providerType: openaiBaseUrlRaw.trim() ? "Custom OpenAI-Compatible Provider" : "Default OpenAI",
    apiKeyConfigured,
    modelReady,
    timeoutSeconds: parseNumberEnv(process.env.AI_TIMEOUT_SECONDS, 45, 5),
    inputUsdPerMillion: parseNumberEnv(process.env.AI_INPUT_USD_PER_MILLION, 0.15, 0),
    outputUsdPerMillion: parseNumberEnv(process.env.AI_OUTPUT_USD_PER_MILLION, 0.6, 0),
  };
}
