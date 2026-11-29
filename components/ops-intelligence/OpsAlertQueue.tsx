import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Info,
  Link2,
  ShieldAlert,
} from "lucide-react";
import { formatIstDateTime } from "@/lib/portal/format";
import type {
  OpsAlert,
  OpsAlertStatus,
  OpsDomain,
  OpsSeverity,
  OpsSignalType,
} from "./types";

export interface OpsAlertQueueProps {
  alerts: readonly OpsAlert[];
  loading?: boolean;
  domainFilter: OpsDomain | "all";
  severityFilter: OpsSeverity | "all";
  statusFilter: OpsAlertStatus | "active" | "all";
  onChangeDomain: (v: OpsDomain | "all") => void;
  onChangeSeverity: (v: OpsSeverity | "all") => void;
  onChangeStatus: (v: OpsAlertStatus | "active" | "all") => void;
  onInspectAlert: (alert: OpsAlert) => void;
}

const DOMAIN_OPTIONS: Array<{ value: OpsDomain | "all"; label: string }> = [
  { value: "all", label: "All Domains" },
  { value: "staffing", label: "Staffing" },
  { value: "gate", label: "Gate" },
  { value: "welfare", label: "Welfare" },
  { value: "inventory", label: "Inventory" },
  { value: "library", label: "Library" },
  { value: "assets", label: "Assets" },
  { value: "data_quality", label: "Data Quality" },
];

const SEVERITY_META: Record<
  OpsSeverity,
  { label: string; edgeClass: string; badgeClass: string }
> = {
  high: {
    label: "High Priority",
    edgeClass: "border-l-4 border-l-[#E56E70]",
    badgeClass: "border-[#E56E70]/50 bg-[#FCE9E5] text-[#B91C1C]",
  },
  attention: {
    label: "Attention",
    edgeClass: "border-l-4 border-l-[#E6A23C]",
    badgeClass: "border-[#E6A23C]/50 bg-[#FFF2DA] text-[#9A5B04]",
  },
  info: {
    label: "Advisory",
    edgeClass: "border-l-4 border-l-[#35BDD0]",
    badgeClass: "border-[#35BDD0]/50 bg-[#E7F6FC] text-[#0E7490]",
  },
};

const SIGNAL_LABEL: Record<OpsSignalType, string> = {
  observed_exception: "Observed exception",
  recurring_pattern: "Recurring pattern",
  early_warning: "Early warning",
};

const STATUS_BADGE: Record<OpsAlertStatus, { label: string; className: string }> = {
  open: {
    label: "Open",
    className: "border-[#E6A23C]/50 bg-[#FFF2DA] text-[#9A5B04]",
  },
  acknowledged: {
    label: "Acknowledged",
    className: "border-[#35BDD0]/50 bg-[#E7F6FC] text-[#0E7490]",
  },
  resolved: {
    label: "Resolved",
    className: "border-[#16A085]/45 bg-[#DDF3E9] text-[#0F766E]",
  },
  dismissed: {
    label: "Dismissed",
    className: "border-slate-300 bg-[#EEF2F6] text-[#475569]",
  },
};

function renderSeverityIcon(severity: OpsSeverity) {
  if (severity === "high") {
    return <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (severity === "attention") {
    return <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  return <Info className="h-3 w-3 shrink-0" aria-hidden="true" />;
}

export function OpsAlertQueue({
  alerts,
  loading = false,
  domainFilter,
  severityFilter,
  statusFilter,
  onChangeDomain,
  onChangeSeverity,
  onChangeStatus,
  onInspectAlert,
}: OpsAlertQueueProps) {
  return (
    <section
      id="ops-alert-queue"
      aria-labelledby="ops-alerts-heading"
      className="rounded-2xl border border-[#E4E8F1] bg-white p-5 shadow-xs"
    >
      <div className="flex flex-col gap-4 border-b border-[#E4E8F1] pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#4958C8]">
            Review Queue
          </p>
          <h2
            id="ops-alerts-heading"
            className="mt-1 text-xl font-bold tracking-tight text-[#202B45]"
          >
            Operational Review Prompts
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Neutral operational prompts raised by deterministic rules. Inspect evidence or record
            an administrative action.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="text-xs font-medium text-[#64748B]">
            <span className="sr-only">Filter by status</span>
            <select
              value={statusFilter}
              onChange={(e) =>
                onChangeStatus(e.target.value as OpsAlertStatus | "active" | "all")
              }
              className="rounded-xl border border-[#E4E8F1] bg-white px-3 py-2 text-xs font-semibold text-[#202B45] focus:border-[#4958C8] focus:outline-none focus:ring-2 focus:ring-[#4958C8]/20"
            >
              <option value="active">Active (Open + Acknowledged)</option>
              <option value="all">All Statuses</option>
              <option value="open">Open Only</option>
              <option value="acknowledged">Acknowledged Only</option>
              <option value="resolved">Resolved Only</option>
              <option value="dismissed">Dismissed Only</option>
            </select>
          </label>

          <label className="text-xs font-medium text-[#64748B]">
            <span className="sr-only">Filter by domain</span>
            <select
              value={domainFilter}
              onChange={(e) =>
                onChangeDomain(e.target.value as OpsDomain | "all")
              }
              className="rounded-xl border border-[#E4E8F1] bg-white px-3 py-2 text-xs font-semibold text-[#202B45] focus:border-[#4958C8] focus:outline-none focus:ring-2 focus:ring-[#4958C8]/20"
            >
              {DOMAIN_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="text-xs font-medium text-[#64748B]">
            <span className="sr-only">Filter by severity</span>
            <select
              value={severityFilter}
              onChange={(e) =>
                onChangeSeverity(e.target.value as OpsSeverity | "all")
              }
              className="rounded-xl border border-[#E4E8F1] bg-white px-3 py-2 text-xs font-semibold text-[#202B45] focus:border-[#4958C8] focus:outline-none focus:ring-2 focus:ring-[#4958C8]/20"
            >
              <option value="all">All Severities</option>
              <option value="high">High Priority</option>
              <option value="attention">Attention</option>
              <option value="info">Advisory (Info)</option>
            </select>
          </label>
        </div>
      </div>

      {loading ? (
        <div className="mt-5 space-y-3" aria-busy="true">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-28 animate-pulse rounded-2xl border border-[#E4E8F1] bg-[#F3F5FB]"
            />
          ))}
        </div>
      ) : alerts.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-[#E4E8F1] bg-[#F3F5FB]/70 p-8 text-center">
          <CheckCircle2
            className="mx-auto h-7 w-7 text-[#475569]"
            aria-hidden="true"
          />
          <p className="mt-2.5 text-sm font-bold text-[#202B45]">
            No alerts match the current filters
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            Review domain readiness above or broaden the status, domain, or severity filter.
          </p>
        </div>
      ) : (
        <ul className="mt-5 space-y-3">
          {alerts.map((alert) => {
            const sev = SEVERITY_META[alert.severity];
            const st = STATUS_BADGE[alert.status];

            return (
              <li key={alert.id}>
                <article
                  className={`rounded-2xl border border-[#E4E8F1] ${sev.edgeClass} bg-white p-4 shadow-xs transition hover:border-[#5867D9]/45 sm:p-5`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${sev.badgeClass}`}
                        >
                          {renderSeverityIcon(alert.severity)}
                          <span>{sev.label}</span>
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${st.className}`}
                        >
                          {st.label}
                        </span>
                        <span className="inline-flex items-center rounded-full border border-[#E4E8F1] bg-[#F3F5FB] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#293B69]">
                          {alert.domain.replace("_", " ")}
                        </span>
                        <span className="text-[11px] font-medium text-[#64748B]">
                          {SIGNAL_LABEL[alert.signal_type]}
                        </span>
                      </div>

                      <h3 className="mt-2.5 text-base font-bold text-[#202B45]">
                        {alert.title}
                      </h3>
                      <p className="mt-1 text-sm leading-relaxed text-[#64748B]">
                        {alert.summary}
                      </p>

                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#64748B]">
                        <span>
                          First seen:{" "}
                          <strong className="font-medium text-[#202B45]">
                            {formatIstDateTime(alert.first_seen_at)}
                          </strong>
                        </span>
                        <span>
                          Last seen:{" "}
                          <strong className="font-medium text-[#202B45]">
                            {formatIstDateTime(alert.last_seen_at)}
                          </strong>
                        </span>
                        <span className="tabular-nums">
                          Occurrences:{" "}
                          <strong className="font-medium text-[#202B45]">
                            {alert.occurrence_count}
                          </strong>
                        </span>
                        {alert.related_alert_ids.length > 0 ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#4958C8]">
                            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {alert.related_alert_ids.length} linked prompt
                              {alert.related_alert_ids.length === 1 ? "" : "s"}
                            </span>
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="shrink-0 sm:self-center">
                      <button
                        type="button"
                        onClick={() => onInspectAlert(alert)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E8F1] bg-[#F3F5FB] px-4 py-2 text-xs font-semibold text-[#202B45] transition hover:border-[#4958C8] hover:bg-[#4958C8] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4958C8]"
                      >
                        <span>Inspect &amp; Act</span>
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
