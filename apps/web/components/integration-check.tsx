"use client";
import { scmFetch, scmJson } from "@/lib/scm-browser";

import { useState } from "react";
import { Link2 } from "lucide-react";
import { Notice } from "./ui";

type ConnectionStatus = "connected" | "configured" | "not_configured" | "error";

type Check = {
  model: boolean;
  redis: boolean;
  provider_type: string;
  base_url: string;
  configured_model: string;
  api_key_configured: boolean;
  connection_status: ConnectionStatus;
  model_available: boolean | null;
  tool_calling_supported: boolean | null;
  structured_output_supported: boolean | null;
  latency_ms: number | null;
  last_success_at: string | null;
  error: string | null;
  error_code: string | null;
  verified: boolean;
};

function formatBoolCheck(value: boolean | null, yes = "Available", no = "Unavailable", idle = "Not verified") {
  if (value === null) return idle;
  return value ? yes : no;
}

function formatTimestamp(iso: string | null) {
  if (!iso) return "Never";
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? iso : parsed.toLocaleString();
}

function formatConnectionStatus(status: ConnectionStatus) {
  if (status === "connected") return "Connected";
  if (status === "error") return "Connection failed";
  if (status === "not_configured") return "Awaiting configuration";
  return "Configured (not verified)";
}

export function IntegrationCheck({ online }: { online: boolean }) {
  const [status, setStatus] = useState<Check>();
  const [usage, setUsage] = useState<{
    requests: number;
    input_tokens: number;
    output_tokens: number;
    estimated_usd: number;
  }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function check() {
    setBusy(true);
    setError("");
    try {
      const response = await scmFetch("/api/ai/integrations?verify=true", { cache: "no-store" });
      const result = await scmJson<Check & { error?: string }>(response, "AI connection check failed.");
      if (!response.ok) throw new Error(result.error);
      setStatus(result);
      const usageResponse = await scmFetch("/api/ai/usage", { cache: "no-store" });
      if (usageResponse.ok) setUsage(await scmJson(usageResponse, "AI usage lookup failed."));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="record-form">
      <div className="row-field">
        <Notice>AI backend {online ? "configured" : "awaiting configuration"}</Notice>
        <button disabled={!online || busy} className="button button-secondary" onClick={check}>
          <Link2 size={16} />
          {busy ? "Checking…" : "Check connections"}
        </button>
      </div>
      {status && (
        <dl className="details-grid">
          <div>
            <dt>AI provider type</dt>
            <dd>{status.provider_type}</dd>
          </div>
          <div>
            <dt>Configured Base URL</dt>
            <dd>{status.base_url || "Default OpenAI endpoint"}</dd>
          </div>
          <div>
            <dt>Configured model</dt>
            <dd>{status.configured_model || "Not configured"}</dd>
          </div>
          <div>
            <dt>API key</dt>
            <dd>{status.api_key_configured ? "Configured" : "Not configured"}</dd>
          </div>
          <div>
            <dt>Connection status</dt>
            <dd>{formatConnectionStatus(status.connection_status)}</dd>
          </div>
          <div>
            <dt>Model availability</dt>
            <dd>{formatBoolCheck(status.model_available)}</dd>
          </div>
          <div>
            <dt>Tool calling &amp; JSON output</dt>
            <dd>
              {status.tool_calling_supported === true && status.structured_output_supported === true
                ? "Supported"
                : status.tool_calling_supported === false || status.structured_output_supported === false
                  ? "Unsupported"
                  : "Not verified"}
            </dd>
          </div>
          <div>
            <dt>Response latency</dt>
            <dd>{status.latency_ms !== null ? `${status.latency_ms} ms` : "—"}</dd>
          </div>
          <div>
            <dt>Last successful connection</dt>
            <dd>{formatTimestamp(status.last_success_at)}</dd>
          </div>
          <div>
            <dt>Background workers</dt>
            <dd>{status.redis ? "Configured" : "Awaiting configuration"}</dd>
          </div>
        </dl>
      )}
      {status?.error && <Notice type="error">{status.error}</Notice>}
      {usage && (
        <div>
          <h3>AI usage — Last 30 days</h3>
          <div className="report-kpis">
            {[
              ["Metered runs", usage.requests],
              ["Input tokens", usage.input_tokens],
              ["Output tokens", usage.output_tokens],
              ["Estimated cost", "$" + Number(usage.estimated_usd).toFixed(4)],
            ].map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
        </div>
      )}
      {error && <Notice type="error">{error}</Notice>}
    </div>
  );
}
