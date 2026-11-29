import { RefreshCw, Send, ShieldCheck } from "lucide-react";
import styles from "./CommsWorkspace.module.css";
import type { CommsComplianceSummary } from "./types";

export interface CommsChannelHeaderProps {
  schoolName?: string | null;
  academicSession?: string | null;
  contextLabel?: string | null;
  compliance?: CommsComplianceSummary | null;
  canDispatch?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  onOpenComposer?: () => void;
}

export function CommsChannelHeader({
  schoolName,
  academicSession,
  contextLabel,
  compliance,
  canDispatch = true,
  onRefresh,
  refreshing = false,
  onOpenComposer,
}: CommsChannelHeaderProps) {
  const smsReady =
    compliance?.dltEntityRegistration.state === "ready" &&
    compliance.senderHeaderRegistration.state === "ready";
  const waReady =
    compliance?.whatsappAccountConnection.state === "ready";

  return (
    <header
      className={`${styles.freshwaveHero} ${styles.cardEnter} rounded-3xl p-6 text-white shadow-xl shadow-[#183A37]/20 sm:p-8`}
    >
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-bold text-white backdrop-blur-md">
              <ShieldCheck className="h-3.5 w-3.5 text-[#E2F8EF]" aria-hidden="true" />
              <span>DronaIQ Comms</span>
            </span>
            {schoolName?.trim() ? (
              <span className="inline-flex items-center rounded-full border border-white/20 bg-white/10 px-3 py-0.5 text-xs font-semibold text-[#E2F8EF]">
                {schoolName.trim()}
              </span>
            ) : null}
            {academicSession?.trim() ? (
              <span className="inline-flex items-center rounded-full border border-white/20 bg-white/10 px-3 py-0.5 text-xs font-semibold text-[#E5F7F7]">
                Session {academicSession.trim()}
              </span>
            ) : null}
            {contextLabel?.trim() ? (
              <span className="inline-flex items-center rounded-full border border-white/20 bg-white/10 px-3 py-0.5 text-xs font-semibold text-white">
                {contextLabel.trim()}
              </span>
            ) : null}
          </div>

          <h1 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            TRAI DLT SMS &amp; WhatsApp Dispatch Studio
          </h1>
          <p className="mt-1 text-sm text-[#E2F8EF]">
            School communication, approved and accountable.
          </p>

          {compliance ? (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 font-semibold text-white">
                SMS DLT:{" "}
                <span>{smsReady ? "Configured" : "Review Required"}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 font-semibold text-white">
                WhatsApp WABA:{" "}
                <span>{waReady ? "Verified" : "Not Verified"}</span>
              </span>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-center">
          {onRefresh ? (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-white/20 disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
            </button>
          ) : null}

          {onOpenComposer && canDispatch ? (
            <button
              type="button"
              onClick={onOpenComposer}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#36BB75] px-5 py-2.5 text-xs font-bold text-[#183A37] shadow-md transition hover:bg-[#E2F8EF]"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Compose Message</span>
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
}
