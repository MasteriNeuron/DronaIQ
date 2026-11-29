export type OpsDomain =
  | "staffing"
  | "inventory"
  | "assets"
  | "library"
  | "gate"
  | "welfare"
  | "data_quality";

export type ScoredDomain =
  | "staffing"
  | "gate"
  | "welfare"
  | "inventory"
  | "library"
  | "assets";

export type OpsSeverity = "info" | "attention" | "high";

export type OpsSignalType =
  | "observed_exception"
  | "recurring_pattern"
  | "early_warning";

export type OpsAlertStatus = "open" | "acknowledged" | "resolved" | "dismissed";

export type OpsAlertAction = "acknowledge" | "resolve" | "dismiss";

export type OpsResolutionType =
  | "completed"
  | "no_longer_applicable"
  | "false_positive";

export type OpsAlertRecordedResolutionType =
  | OpsResolutionType
  | "auto_cleared"
  | "dismissed_by_reviewer";

export type OpsHealthState =
  | "healthy"
  | "attention"
  | "at_risk"
  | "insufficient_data";

export type CoverageStatus =
  | "assessed_clear"
  | "assessed_with_alerts"
  | "stale"
  | "no_data"
  | "failed";

export type DomainDataStatus = "fresh" | "stale" | "no_data" | "failed";

export interface DomainCoverage {
  status: CoverageStatus;
  assessed: boolean;
  weight: number;
}

export interface DomainFreshness {
  status: DomainDataStatus;
  record_count: number;
  last_activity_at: string | null;
  age_days: number | null;
  stale_after_days: number;
  error?: string;
}

export interface SnapshotComparison {
  available: boolean;
  comparable: boolean;
  delta: number | null;
  previous_score: number | null;
  previous_date: string | null;
  coverage_changed: boolean;
  note: string;
}

export interface OpsSummarySnapshot {
  id: string;
  snapshot_date: string;
  computed_at: string;
  ruleset_version: string;
  weights_version: string;
  age_days: number;
  stale: boolean;
  domain_scores: Partial<Record<ScoredDomain, number | null>>;
  coverage: Partial<Record<ScoredDomain, DomainCoverage>>;
  coverage_pct: number;
  min_coverage_pct: number;
  freshness: Partial<Record<ScoredDomain, DomainFreshness>>;
  explanation: string[];
}

export interface OpsOutcomesSummary {
  window_days: number;
  alerts_raised: number;
  acknowledged: number;
  avg_minutes_to_acknowledge: number | null;
  resolved_by_people: number;
  avg_minutes_to_resolve: number | null;
  auto_cleared: number;
  dismissed: number;
  recurring_conditions: number;
}

export interface OpsLastRunSummary {
  id: string;
  status: string;
  started_at: string;
  completed_at: string | null;
}

export interface OpsSummaryResponse {
  as_of: string;
  has_snapshot: boolean;
  health_state: OpsHealthState;
  overall_score: number | null;
  message: string | null;
  snapshot: OpsSummarySnapshot | null;
  last_successful_scan: {
    run_id: string;
    completed_at: string;
  } | null;
  last_run: OpsLastRunSummary | null;
  open_alerts: {
    total: number;
    by_domain: Partial<Record<OpsDomain, number>>;
    by_severity: Partial<Record<OpsSeverity, number>>;
  };
  trend: {
    vs_previous: SnapshotComparison;
    vs_7_days: SnapshotComparison;
    vs_30_days: SnapshotComparison;
  } | null;
  outcomes: OpsOutcomesSummary;
}

export interface OpsAlert {
  id: string;
  tenant_id: string;
  domain: OpsDomain;
  severity: OpsSeverity;
  signal_type: OpsSignalType;
  rule_id: string;
  rule_version: number;
  dedupe_key: string;
  title: string;
  summary: string;
  evidence_json: Record<string, unknown>;
  related_alert_ids: string[];
  status: OpsAlertStatus;
  version: number;
  occurrence_count: number;
  first_seen_at: string;
  last_seen_at: string;
  assigned_to: string | null;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  due_at: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  dismissed_at: string | null;
  resolution_type: OpsAlertRecordedResolutionType | null;
  resolution_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface OpsAlertsQuery {
  status?: OpsAlertStatus;
  domain?: OpsDomain;
  severity?: OpsSeverity;
  active?: boolean;
  limit?: number;
  offset?: number;
}

export interface OpsAlertTransitionPayload {
  action: OpsAlertAction;
  expected_version: number;
  resolution_type?: OpsResolutionType;
  note?: string;
}

export type OpsScanRunStatus =
  | "queued"
  | "running"
  | "completed"
  | "completed_with_warnings"
  | "failed"
  | "cancelled";

export interface OpsScanRun {
  id: string;
  tenant_id: string;
  scan_type: string;
  ruleset_version: string;
  status: OpsScanRunStatus;
  domains_evaluated_json: string[];
  records_examined: number;
  alerts_created: number;
  alerts_updated: number;
  freshness_json: Partial<Record<ScoredDomain, DomainFreshness>>;
  errors_json: Array<Record<string, unknown>>;
  duration_ms: number | null;
  trigger_type: "manual" | "scheduled" | string;
  triggered_by: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface OpsScanResult {
  run: OpsScanRun;
  snapshot: Record<string, unknown>;
  alerts: {
    created: number;
    updated: number;
    auto_cleared: number;
  };
  explanation: string[];
}

export interface EffectiveOpsRule {
  rule_id: string;
  version: number;
  domain: OpsDomain;
  title: string;
  enabled: boolean;
  threshold: Record<string, unknown>;
  window_days: number;
  severity_policy: Record<string, unknown>;
  customised: boolean;
}

export interface OpsRulesResponse {
  ruleset_version: string;
  rules: EffectiveOpsRule[];
}

export interface OpsRuleUpdatePayload {
  enabled?: boolean;
  threshold_json?: Record<string, unknown>;
  evaluation_window_days?: number;
  severity_policy?: Record<string, string | boolean | number>;
}
