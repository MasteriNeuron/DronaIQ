import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  ShieldAlert,
} from "lucide-react";
import type { CommsComplianceSummary, ReadinessState } from "./types";

export interface CommsComplianceStripProps {
  compliance: CommsComplianceSummary | null;
  available: boolean;
}

const READINESS_META: Record<
  ReadinessState,
  { label: string; badgeClass: string }
> = {
  ready: {
    label: "Ready",
    badgeClass: "border-[#087F63]/35 bg-[#DDF3E9] text-[#087F63]",
  },
  needs_review: {
    label: "Needs Review",
    badgeClass: "border-[#B45309]/35 bg-[#FFF2DA] text-[#B45309]",
  },
  not_configured: {
    label: "Not Configured",
    badgeClass: "border-[#E1EAE6] bg-[#EEF2F6] text-[#475569]",
  },
  not_verified: {
    label: "Not Verified",
    badgeClass: "border-[#B91C1C]/35 bg-[#FCE9E5] text-[#B91C1C]",
  },
};

function renderStateIcon(state: ReadinessState) {
  if (state === "ready") {
    return <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (state === "needs_review") {
    return <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  if (state === "not_verified") {
    return <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
  return <HelpCircle className="h-3 w-3 shrink-0" aria-hidden="true" />;
}

export function CommsComplianceStrip({
  compliance,
  available,
}: CommsComplianceStripProps) {
  if (!available || !compliance) {
    return (
      <section
        aria-label="Compliance and channel readiness"
        className="rounded-3xl border border-[#E1EAE6] bg-white p-5 shadow-xs"
      >
        <p className="text-xs font-bold uppercase tracking-wider text-[#0F746C]">
          Compliance &amp; Channel Readiness
        </p>
        <p className="mt-1.5 text-sm font-medium text-[#64748B]">
          Channel registration and quiet-hours compliance telemetry is not loaded in this
          view. Dispatch readiness cannot be verified until backend checks respond.
        </p>
      </section>
    );
  }

  const cards: Array<{
    title: string;
    state: ReadinessState;
    detail: string;
  }> = [
    {
      title: "DLT Entity Registration",
      state: compliance.dltEntityRegistration.state,
      detail:
        compliance.dltEntityRegistration.entityIdMasked ||
        compliance.dltEntityRegistration.detail ||
        "Entity PE ID status",
    },
    {
      title: "Sender / Header IDs",
      state: compliance.senderHeaderRegistration.state,
      detail:
        typeof compliance.senderHeaderRegistration.approvedHeadersCount === "number"
          ? `${compliance.senderHeaderRegistration.approvedHeadersCount} approved header(s)`
          : compliance.senderHeaderRegistration.configuredHeader || "Sender registry",
    },
    {
      title: "DLT Templates",
      state: compliance.dltTemplateApproval.state,
      detail:
        typeof compliance.dltTemplateApproval.approvedCount === "number"
          ? `${compliance.dltTemplateApproval.approvedCount} approved DLT template(s)`
          : "TRAI template approvals",
    },
    {
      title: "WhatsApp Account",
      state: compliance.whatsappAccountConnection.state,
      detail:
        compliance.whatsappAccountConnection.wabaDisplayName ||
        compliance.whatsappAccountConnection.detail ||
        "WABA connection",
    },
    {
      title: "WhatsApp Templates",
      state: compliance.whatsappTemplateApproval.state,
      detail:
        typeof compliance.whatsappTemplateApproval.approvedCount === "number"
          ? `${compliance.whatsappTemplateApproval.approvedCount} Meta-approved template(s)`
          : "Meta template approvals",
    },
    {
      title: "Consent Policy",
      state: compliance.consentPolicy.state,
      detail:
        compliance.consentPolicy.summaryText ||
        "DPDP promotional consent enforced for marketing messages",
    },
    {
      title: "Quiet-Hours Policy",
      state: compliance.quietHoursPolicy.state,
      detail:
        compliance.quietHoursPolicy.isQuietHoursActive &&
        compliance.quietHoursPolicy.reopensAtLabel
          ? `Hold active · Reopens ${compliance.quietHoursPolicy.reopensAtLabel}`
          : compliance.quietHoursPolicy.quietWindowLabel ||
            compliance.quietHoursPolicy.summaryText ||
            "Configured delivery window",
    },
    {
      title: "Provider Connectivity",
      state: compliance.providerConnectivity.state,
      detail:
        compliance.providerConnectivity.detail || "SMS & WhatsApp transport health",
    },
  ];

  return (
    <section aria-labelledby="comms-compliance-heading">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#0F746C]">
            Regulatory &amp; Policy Separation
          </p>
          <h2
            id="comms-compliance-heading"
            className="text-lg font-bold text-[#202B45]"
          >
            Channel &amp; Compliance Readiness
          </h2>
        </div>
        {compliance.quietHoursPolicy.isQuietHoursActive ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#B45309]/40 bg-[#FFF2DA] px-3 py-1 text-xs font-semibold text-[#B45309]">
            <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Quiet Hours Active</span>
          </span>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => {
          const meta = READINESS_META[card.state];
          return (
            <article
              key={card.title}
              className="rounded-2xl border border-[#E1EAE6] bg-white p-4 shadow-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-xs font-bold text-[#202B45]">{card.title}</h3>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                >
                  {renderStateIcon(card.state)}
                  <span>{meta.label}</span>
                </span>
              </div>
              <p className="mt-2 text-xs text-[#64748B]">{card.detail}</p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
