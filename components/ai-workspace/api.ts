import { portalFetchJson } from "@/lib/portal/api";
import type {
  AgentKey,
  AiActionProposal,
  AiLanguage,
  AiOrchestrationResult,
  AiQuotaState,
  AiQuotaUpdatePayload,
  AiUsageResponse,
  KnowledgeSyncResult,
  MisMetricDef,
  MisQueryResponse,
  ProposalsFilter,
} from "./types";

const BASE = "/api/v1/ai";

export function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

export async function generateExecutiveBrief(opts: {
  language: AiLanguage;
  idempotencyKey?: string;
}): Promise<AiOrchestrationResult> {
  return portalFetchJson<AiOrchestrationResult>(`${BASE}/brief/generate`, {
    method: "POST",
    body: {
      language: opts.language,
      idempotency_key: opts.idempotencyKey ?? makeIdempotencyKey("brief"),
    },
  });
}

export async function orchestrateAiPrompt(opts: {
  prompt: string;
  language: AiLanguage;
  agentKey?: AgentKey;
  idempotencyKey?: string;
  params?: Record<string, Record<string, unknown>>;
}): Promise<AiOrchestrationResult> {
  return portalFetchJson<AiOrchestrationResult>(`${BASE}/orchestrate`, {
    method: "POST",
    body: {
      prompt: opts.prompt,
      language: opts.language,
      ...(opts.agentKey ? { agent_key: opts.agentKey } : {}),
      idempotency_key: opts.idempotencyKey ?? makeIdempotencyKey("orch"),
      ...(opts.params ? { params: opts.params } : {}),
    },
  });
}

export async function fetchMisCatalogue(
  signal?: AbortSignal
): Promise<{ metrics: MisMetricDef[] }> {
  return portalFetchJson<{ metrics: MisMetricDef[] }>(`${BASE}/mis/query`, {
    signal,
  });
}

export async function queryMis(opts: {
  question?: string;
  metric?: string;
  filters?: Record<string, unknown>;
  language: AiLanguage;
}): Promise<MisQueryResponse> {
  return portalFetchJson<MisQueryResponse>(`${BASE}/mis/query`, {
    method: "POST",
    body: {
      ...(opts.question ? { question: opts.question } : {}),
      ...(opts.metric ? { metric: opts.metric } : {}),
      ...(opts.filters ? { filters: opts.filters } : {}),
      language: opts.language,
    },
  });
}

export async function fetchAiProposals(
  filter: ProposalsFilter = {},
  signal?: AbortSignal
): Promise<{ items: AiActionProposal[] }> {
  const params = new URLSearchParams();
  if (filter.status) params.set("status", filter.status);
  if (filter.proposal_type) params.set("proposal_type", filter.proposal_type);
  if (filter.limit !== undefined) params.set("limit", String(filter.limit));
  if (filter.offset !== undefined) params.set("offset", String(filter.offset));
  const qs = params.toString();
  return portalFetchJson<{ items: AiActionProposal[] }>(
    `${BASE}/proposals${qs ? `?${qs}` : ""}`,
    { signal }
  );
}

export async function decideAiProposal(
  proposalId: string,
  payload: { decision: "approve" | "dismiss"; note?: string }
): Promise<AiActionProposal> {
  return portalFetchJson<AiActionProposal>(
    `${BASE}/proposals/${encodeURIComponent(proposalId)}`,
    {
      method: "PATCH",
      body: payload,
    }
  );
}

export async function fetchAiUsageAndQuota(
  opts: { from?: string; to?: string; signal?: AbortSignal } = {}
): Promise<AiUsageResponse> {
  const params = new URLSearchParams();
  if (opts.from) params.set("from", opts.from);
  if (opts.to) params.set("to", opts.to);
  const qs = params.toString();
  return portalFetchJson<AiUsageResponse>(
    `${BASE}/usage${qs ? `?${qs}` : ""}`,
    { signal: opts.signal }
  );
}

export async function updateAiQuota(
  payload: AiQuotaUpdatePayload
): Promise<AiQuotaState> {
  return portalFetchJson<AiQuotaState>(`${BASE}/quota`, {
    method: "PATCH",
    body: payload,
  });
}

export async function syncCircularsToKnowledgeBase(): Promise<KnowledgeSyncResult> {
  return portalFetchJson<KnowledgeSyncResult>(
    `${BASE}/knowledge/sync-announcements`,
    {
      method: "POST",
    }
  );
}
