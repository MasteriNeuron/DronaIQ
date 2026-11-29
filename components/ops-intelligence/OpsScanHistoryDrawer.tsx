"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, RefreshCw, X } from "lucide-react";
import { PortalApiError } from "@/lib/portal/api";
import { formatIstDateTime } from "@/lib/portal/format";
import { fetchOpsRuns } from "./api";
import styles from "./OpsIntelligence.module.css";
import type { OpsScanRun, OpsScanRunStatus } from "./types";

export interface OpsScanHistoryDrawerProps {
  open: boolean;
  onClose: () => void;
}

const RUN_STATUS_STYLE: Record<
  OpsScanRunStatus,
  { label: string; badgeClass: string }
> = {
  queued: {
    label: "Queued",
    badgeClass: "border-slate-300 bg-[#EEF2F6] text-[#475569]",
  },
  running: {
    label: "Running",
    badgeClass: "border-[#35BDD0]/50 bg-[#E7F6FC] text-[#0E7490]",
  },
  completed: {
    label: "Completed",
    badgeClass: "border-[#16A085]/45 bg-[#DDF3E9] text-[#0F766E]",
  },
  completed_with_warnings: {
    label: "Completed with Warnings",
    badgeClass: "border-[#E6A23C]/50 bg-[#FFF2DA] text-[#9A5B04]",
  },
  failed: {
    label: "Failed",
    badgeClass: "border-[#E56E70]/55 bg-[#FCE9E5] text-[#B91C1C]",
  },
  cancelled: {
    label: "Cancelled",
    badgeClass: "border-slate-300 bg-[#EEF2F6] text-[#475569]",
  },
};

export function OpsScanHistoryDrawer({ open, onClose }: OpsScanHistoryDrawerProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [runs, setRuns] = useState<OpsScanRun[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetchOpsRuns({ limit: 30, signal: controller.signal });
        setRuns(res.items ?? []);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setErrorMsg(
          err instanceof PortalApiError
            ? err.message
            : "Unable to load scan history."
        );
      } finally {
        setLoading(false);
      }
    }
    void load();

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      controller.abort();
      window.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#101B36]/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ops-runs-drawer-title"
    >
      <div
        className={`${styles.drawerPanelEnter} flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl`}
      >
        <header className="flex items-start justify-between gap-4 border-b border-[#E4E8F1] bg-white/85 px-6 py-4 backdrop-blur-xl">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#4958C8]">
              Scan Execution Audit
            </p>
            <h2
              id="ops-runs-drawer-title"
              className="mt-1 text-lg font-bold text-[#202B45]"
            >
              Campus Scan History
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close scan history drawer"
            className="rounded-full border border-[#E4E8F1] bg-white p-2 text-[#202B45] transition hover:bg-[#F3F5FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4958C8]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {errorMsg ? (
            <div
              role="alert"
              className="rounded-2xl border border-[#E56E70]/55 bg-[#FCE9E5] p-4 text-xs font-semibold text-[#B91C1C]"
            >
              {errorMsg}
            </div>
          ) : null}

          {loading ? (
            <div className="space-y-3" aria-busy="true">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-24 animate-pulse rounded-2xl border border-[#E4E8F1] bg-[#F3F5FB]"
                />
              ))}
            </div>
          ) : runs.length === 0 ? (
            <div className="rounded-2xl border border-[#E4E8F1] bg-[#F3F5FB] p-8 text-center">
              <Clock className="mx-auto h-7 w-7 text-[#475569]" aria-hidden="true" />
              <p className="mt-2.5 text-sm font-bold text-[#202B45]">
                No campus scan runs recorded yet
              </p>
              <p className="mt-1 text-xs text-[#64748B]">
                Trigger a manual campus scan from the command header to inspect execution logs.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {runs.map((run) => {
                const statusMeta =
                  RUN_STATUS_STYLE[run.status] ?? RUN_STATUS_STYLE.completed;
                const durationLabel =
                  typeof run.duration_ms === "number"
                    ? run.duration_ms >= 1000
                      ? `${(run.duration_ms / 1000).toFixed(2)}s`
                      : `${run.duration_ms}ms`
                    : "In progress";

                return (
                  <li
                    key={run.id}
                    className="rounded-2xl border border-[#E4E8F1] bg-white p-4 shadow-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}
                      >
                        {run.status === "completed" ? (
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        ) : run.status === "running" ? (
                          <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>{statusMeta.label}</span>
                      </span>
                      <span className="font-mono text-[11px] text-[#64748B]">
                        {run.id.slice(0, 8)}… · {run.trigger_type} ·{" "}
                        {run.ruleset_version}
                      </span>
                    </div>

                    <dl className="mt-3 grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
                      <div>
                        <dt className="text-[#64748B]">Started (IST)</dt>
                        <dd className="mt-0.5 font-medium text-[#202B45]">
                          {formatIstDateTime(run.started_at)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#64748B]">Duration</dt>
                        <dd className="mt-0.5 font-semibold text-[#202B45] tabular-nums">
                          {durationLabel}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#64748B]">Alerts New / Updated</dt>
                        <dd className="mt-0.5 font-semibold text-[#202B45] tabular-nums">
                          {run.alerts_created} / {run.alerts_updated}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#64748B]">Records Examined</dt>
                        <dd className="mt-0.5 font-semibold text-[#202B45] tabular-nums">
                          {run.records_examined}
                        </dd>
                      </div>
                    </dl>

                    {run.domains_evaluated_json.length > 0 ? (
                      <p className="mt-2.5 text-[11px] text-[#64748B]">
                        Evaluated:{" "}
                        <span className="font-medium text-[#202B45]">
                          {run.domains_evaluated_json.join(", ")}
                        </span>
                      </p>
                    ) : null}

                    {run.errors_json.length > 0 ? (
                      <div className="mt-2.5 rounded-xl border border-[#E6A23C]/50 bg-[#FFF2DA] p-2.5 text-[11px] text-[#9A5B04]">
                        {run.errors_json.map((e, i) => (
                          <p key={i}>
                            {String(e.domain ?? "feed")}: {String(e.code ?? "warning")}{" "}
                            {e.detail ? `(${String(e.detail)})` : ""}
                          </p>
                        ))}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
