import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  XCircle,
} from "lucide-react";
import type {
  CommsAudienceSummary,
  CommsComplianceSummary,
  CommsPreflightCheck,
  CommsTemplateItem,
  PreflightCheckStatus,
} from "./types";

export interface CommsCompliancePreflightProps {
  template: CommsTemplateItem;
  audience: CommsAudienceSummary | null;
  missingVariablesCount: number;
  compliance: CommsComplianceSummary | null;
  canDispatch: boolean;
  hasDispatchHandler: boolean;
}

const CHECK_META: Record<
  PreflightCheckStatus,
  { label: string; badgeClass: string }
> = {
  passed: {
    label: "Passed",
    badgeClass: "border-[#087F63]/35 bg-[#DDF3E9] text-[#087F63]",
  },
  needs_review: {
    label: "Needs Review",
    badgeClass: "border-[#B45309]/35 bg-[#FFF2DA] text-[#B45309]",
  },
  blocked: {
    label: "Blocked",
    badgeClass: "border-[#B91C1C]/35 bg-[#FCE9E5] text-[#B91C1C]",
  },
  unavailable: {
    label: "Unavailable",
    badgeClass: "border-[#E1EAE6] bg-[#EEF2F6] text-[#475569]",
  },
};

function renderStatusIcon(status: PreflightCheckStatus) {
  if (status === "passed") {
    return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (status === "needs_review") {
    return <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (status === "blocked") {
    return <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  return <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

export function buildEvaluatedPreflightChecks(
  props: CommsCompliancePreflightProps
): { checks: CommsPreflightCheck[]; isDispatchAllowed: boolean; blockReason: string | null } {
  const { template, audience, missingVariablesCount, compliance, canDispatch, hasDispatchHandler } =
    props;

  const backendChecks = compliance?.preflightChecks ?? [];
  const derived: CommsPreflightCheck[] = [
    {
      id: "template_approved",
      label: "Template Approved",
      status: template.approvalStatus === "approved" ? "passed" : "blocked",
      detail:
        template.approvalStatus === "approved"
          ? `${template.name} is marked approved`
          : `Current template status is ${template.approvalStatus}`,
    },
    {
      id: "channel_configured",
      label:
        template.channel === "sms"
          ? "TRAI DLT Entity & Sender"
          : "WhatsApp Business Account",
      status: !compliance
        ? "unavailable"
        : template.channel === "sms"
          ? compliance.dltEntityRegistration.state === "ready" &&
            compliance.senderHeaderRegistration.state === "ready"
            ? "passed"
            : "blocked"
          : compliance.whatsappAccountConnection.state === "ready"
            ? "passed"
            : "blocked",
      detail: !compliance
        ? "Compliance state unavailable from backend"
        : template.channel === "sms"
          ? compliance.senderHeaderRegistration.configuredHeader || "DLT check"
          : compliance.whatsappAccountConnection.wabaDisplayName || "WABA status",
    },
    {
      id: "variables_mapped",
      label: "Required Variables Mapped",
      status: missingVariablesCount === 0 ? "passed" : "blocked",
      detail:
        missingVariablesCount === 0
          ? "All template variables populated"
          : `${missingVariablesCount} variable(s) missing`,
    },
    {
      id: "audience_consent",
      label: "Audience & Consent Policy",
      status: !audience ? "blocked" : audience.consentState,
      detail: !audience
        ? "Select an authorised target audience"
        : audience.consentState === "passed"
          ? `${audience.label} consent verified`
          : audience.exclusionSummary || "Consent review or unavailable check",
    },
    {
      id: "quiet_hours",
      label: "Quiet-Hours Policy",
      status: !compliance
        ? "unavailable"
        : compliance.quietHoursPolicy.isQuietHoursActive
          ? "blocked"
          : compliance.quietHoursPolicy.state === "ready"
            ? "passed"
            : "needs_review",
      detail: !compliance
        ? "Quiet-hours status unavailable"
        : compliance.quietHoursPolicy.isQuietHoursActive
          ? `Hold active${compliance.quietHoursPolicy.reopensAtLabel ? ` · Reopens ${compliance.quietHoursPolicy.reopensAtLabel}` : ""}`
          : compliance.quietHoursPolicy.quietWindowLabel || "Within permitted send window",
    },
    {
      id: "user_permission",
      label: "Authorised Dispatch Permission",
      status: canDispatch && hasDispatchHandler ? "passed" : "blocked",
      detail: !canDispatch
        ? "Your current role cannot dispatch communications"
        : !hasDispatchHandler
          ? "Dispatch callback is not wired in this view"
          : "Authorised role confirmed",
    },
  ];

  // Merge backend authoritative checks first if supplied
  const merged = [...backendChecks, ...derived];
  const blocker = merged.find(
    (c) => c.status === "blocked" || c.status === "unavailable"
  );

  return {
    checks: merged,
    isDispatchAllowed: !blocker,
    blockReason: blocker
      ? blocker.detail || `${blocker.label} (${blocker.status})`
      : null,
  };
}

export function CommsCompliancePreflight(props: CommsCompliancePreflightProps) {
  const { checks, isDispatchAllowed, blockReason } =
    buildEvaluatedPreflightChecks(props);
  const quietHold = props.compliance?.quietHoursPolicy.isQuietHoursActive === true;

  return (
    <section
      aria-labelledby="comms-preflight-heading"
      className="space-y-3 rounded-2xl border border-[#E1EAE6] bg-white p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E1EAE6] pb-2.5">
        <h3
          id="comms-preflight-heading"
          className="text-xs font-bold uppercase tracking-wider text-[#202B45]"
        >
          Mandatory Compliance Preflight
        </h3>
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
            isDispatchAllowed
              ? CHECK_META.passed.badgeClass
              : CHECK_META.blocked.badgeClass
          }`}
        >
          {isDispatchAllowed ? "All Checks Passed" : "Dispatch Blocked"}
        </span>
      </div>

      {quietHold ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-[#B45309]/40 bg-[#FFF2DA] p-3 text-xs font-semibold text-[#B45309]"
        >
          <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p>Quiet-Hours Policy Hold Active</p>
            <p className="mt-0.5 font-normal text-[#202B45]">
              {props.compliance?.quietHoursPolicy.reopensAtLabel
                ? `Permitted delivery resumes at ${props.compliance.quietHoursPolicy.reopensAtLabel}.`
                : props.compliance?.quietHoursPolicy.summaryText ||
                  "School quiet hours prevent immediate broadcast."}
            </p>
          </div>
        </div>
      ) : null}

      <ul className="space-y-2">
        {checks.map((chk, idx) => {
          const meta = CHECK_META[chk.status];
          return (
            <li
              key={`${chk.id}-${idx}`}
              className="flex items-start justify-between gap-3 rounded-xl border border-[#E1EAE6] bg-[#F5F8F7]/60 px-3 py-2.5 text-xs"
            >
              <div className="min-w-0">
                <p className="font-bold text-[#202B45]">{chk.label}</p>
                {chk.detail ? (
                  <p className="mt-0.5 text-[11px] text-[#64748B]">{chk.detail}</p>
                ) : null}
              </div>

              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
              >
                {renderStatusIcon(chk.status)}
                <span>{meta.label}</span>
              </span>
            </li>
          );
        })}
      </ul>

      {!isDispatchAllowed && blockReason ? (
        <p className="text-xs font-semibold text-[#B91C1C]">
          Blocker: {blockReason}
        </p>
      ) : null}
    </section>
  );
}
