export type AiLanguage = "en" | "hi";

export type AgentKey =
  | "principal_intelligence"
  | "teacher_assistant"
  | "student_tutor"
  | "parent_concierge"
  | "admissions_public"
  | "finance_intelligence"
  | "operations_coordinator"
  | "compliance_reviewer";

export type AiTaskStatus =
  | "created"
  | "planning"
  | "running"
  | "awaiting_approval"
  | "completed"
  | "failed"
  | "cancelled"
  | "expired";

export type ProposalStatus = "draft" | "approved" | "dismissed";

export type ProposalType =
  | "executive_brief"
  | "circular_draft"
  | "parent_reply_draft"
  | "substitution_plan";

export interface AiCitation {
  source_type: string;
  source_id: string;
  title: string;
  excerpt: string;
  as_of?: string;
}

export interface AiActionProposal {
  id: string;
  tenant_id: string;
  task_id: string;
  proposal_type: ProposalType;
  title: string;
  body: string;
  payload_json: Record<string, unknown>;
  citations_json: AiCitation[];
  status: ProposalStatus;
  created_by: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
}

export interface AiOrchestrationResult {
  task: {
    id: string;
    status: AiTaskStatus;
    agent_key: AgentKey;
    error_code: string | null;
  };
  answer: string;
  grounded: boolean;
  citations: AiCitation[];
  proposals: AiActionProposal[];
  duplicate: boolean;
  reported_at: string | null;
}

export interface MisMetricDef {
  id: string;
  title: string;
  description: string;
  source: string;
}

export interface MisQueryResponse {
  metric: string;
  title: string;
  filters: Record<string, unknown>;
  answer: string;
  data: unknown;
  reported_at: string;
  source: string;
  citations: AiCitation[];
  picked_by: "request" | "model" | "classifier";
}

export interface AiUsageTotals {
  requests: number;
  input_tokens: number;
  output_tokens: number;
  avg_latency_ms: number;
  fallbacks: number;
  refused: number;
  errors: number;
}

export interface AiUsageByAgent {
  agent_key: string;
  requests: number;
  tokens: number;
}

export interface AiUsageByDay {
  day: string;
  requests: number;
  tokens: number;
}

export interface AiQuotaState {
  configured: boolean;
  monthly_request_cap: number | null;
  monthly_token_cap: number | null;
  soft_warning_pct: number;
  hard_cap_enabled: boolean;
  enabled_agent_keys: AgentKey[] | null;
  used_requests: number;
  used_tokens: number;
  period_start: string;
}

export interface AiUsageResponse {
  from: string;
  to: string;
  usage: {
    totals: AiUsageTotals;
    by_agent: AiUsageByAgent[];
    by_day: AiUsageByDay[];
  };
  quota: AiQuotaState;
}

export interface AiQuotaUpdatePayload {
  monthly_request_cap?: number | null;
  monthly_token_cap?: number | null;
  soft_warning_pct?: number;
  hard_cap_enabled?: boolean;
  enabled_agent_keys?: AgentKey[];
}

export interface KnowledgeSyncResult {
  created: number;
  updated: number;
  archived: number;
  unchanged: number;
}

export interface ProposalsFilter {
  status?: ProposalStatus;
  proposal_type?: ProposalType;
  limit?: number;
  offset?: number;
}
