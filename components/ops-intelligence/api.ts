import { portalFetchJson } from "@/lib/portal/api";
import type {
  OpsAlert,
  OpsAlertsQuery,
  OpsAlertTransitionPayload,
  OpsRulesResponse,
  OpsRuleUpdatePayload,
  OpsScanResult,
  OpsScanRun,
  OpsSummaryResponse,
} from "./types";

const BASE = "/api/v1/ops-intelligence";

export async function fetchOpsSummary(
  signal?: AbortSignal
): Promise<OpsSummaryResponse> {
  return portalFetchJson<OpsSummaryResponse>(`${BASE}/summary`, { signal });
}

export async function triggerOpsScan(): Promise<OpsScanResult> {
  return portalFetchJson<OpsScanResult>(`${BASE}/scan`, {
    method: "POST",
  });
}

export async function fetchOpsRuns(
  opts: { limit?: number; offset?: number; signal?: AbortSignal } = {}
): Promise<{ items: OpsScanRun[] }> {
  const params = new URLSearchParams();
  if (opts.limit !== undefined) params.set("limit", String(opts.limit));
  if (opts.offset !== undefined) params.set("offset", String(opts.offset));
  const qs = params.toString();
  return portalFetchJson<{ items: OpsScanRun[] }>(
    `${BASE}/runs${qs ? `?${qs}` : ""}`,
    { signal: opts.signal }
  );
}

export async function fetchOpsAlerts(
  query: OpsAlertsQuery = {},
  signal?: AbortSignal
): Promise<{ items: OpsAlert[] }> {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.domain) params.set("domain", query.domain);
  if (query.severity) params.set("severity", query.severity);
  if (query.active !== undefined) {
    params.set("active", query.active ? "true" : "false");
  }
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.offset !== undefined) params.set("offset", String(query.offset));
  const qs = params.toString();
  return portalFetchJson<{ items: OpsAlert[] }>(
    `${BASE}/alerts${qs ? `?${qs}` : ""}`,
    { signal }
  );
}

export async function transitionOpsAlert(
  alertId: string,
  payload: OpsAlertTransitionPayload
): Promise<OpsAlert> {
  return portalFetchJson<OpsAlert>(
    `${BASE}/alerts/${encodeURIComponent(alertId)}`,
    {
      method: "PATCH",
      body: payload,
    }
  );
}

export async function fetchOpsRules(
  signal?: AbortSignal
): Promise<OpsRulesResponse> {
  return portalFetchJson<OpsRulesResponse>(`${BASE}/rules`, { signal });
}

export async function updateOpsRule(
  ruleId: string,
  payload: OpsRuleUpdatePayload
): Promise<Record<string, unknown>> {
  return portalFetchJson<Record<string, unknown>>(
    `${BASE}/rules/${encodeURIComponent(ruleId)}`,
    {
      method: "PATCH",
      body: payload,
    }
  );
}
