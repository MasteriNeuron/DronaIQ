"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Link2, RefreshCw, X } from "lucide-react";
import { PortalApiError } from "@/lib/portal/api";
import { formatIstDateTime } from "@/lib/portal/format";
import { transitionOpsAlert } from "./api";
import styles from "./OpsIntelligence.module.css";
import type { OpsAlert, OpsResolutionType } from "./types";

export interface OpsAlertActionDrawerProps {
  alert: OpsAlert | null;
  relatedAlerts?: readonly OpsAlert[];
  canManage?: boolean;
  onClose: () => void;
  onSelectRelated?: (alertId: string) => void;
  onAlertUpdated: (updated: OpsAlert) => void;
  onConflictRefresh: () => Promise<void>;
}

function renderEvidenceValue(val: unknown): string {
  if (val === null || val === undefined) return "Not assessed";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "number") return Number.isFinite(val) ? String(val) : "—";
  if (typeof val === "string") return val;
  if (Array.isArray(val)) {
    return val.length === 0 ? "None" : `${val.length} item(s)`;
  }
  return "Structured data";
}

export function OpsAlertActionDrawer(props: OpsAlertActionDrawerProps) {
  if (!props.alert) {
    return null;
  }
  return <OpsAlertActionDrawerInner key={props.alert.id} {...props} alert={props.alert} />;
}

function OpsAlertActionDrawerInner({
  alert,
  relatedAlerts = [],
  canManage = true,
  onClose,
  onSelectRelated,
  onAlertUpdated,
  onConflictRefresh,
}: Omit<OpsAlertActionDrawerProps, "alert"> & { alert: OpsAlert }) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [resolutionType, setResolutionType] = useState<OpsResolutionType>("completed");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [onClose]);

  const isTerminal = alert.status === "resolved" || alert.status === "dismissed";
  const evidenceEntries = Object.entries(alert.evidence_json ?? {});

  async function submitTransition(action: "acknowledge" | "resolve" | "dismiss") {
    if (!alert || submitting || !canManage || isTerminal) return;

    setErrorMsg(null);
    setConflictNotice(null);

    const trimmedNote = note.trim();
    if (action === "dismiss" && trimmedNote.length < 3) {
      setErrorMsg("Dismissing an alert requires a brief reason (at least 3 characters).");
      return;
    }

    setSubmitting(true);
    try {
      const updated = await transitionOpsAlert(alert.id, {
        action,
        expected_version: alert.version,
        ...(action === "resolve" ? { resolution_type: resolutionType } : {}),
        ...(trimmedNote ? { note: trimmedNote } : {}),
      });
      onAlertUpdated(updated);
      setNote("");
    } catch (err) {
      if (err instanceof PortalApiError && err.status === 409) {
        setConflictNotice(
          "This alert was updated by another administrator. Refreshing latest state..."
        );
        await onConflictRefresh();
      } else if (err instanceof PortalApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("Unable to update this alert right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#101B36]/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ops-alert-drawer-title"
    >
      <div
        className={`${styles.drawerPanelEnter} flex h-full w-full max-w-xl flex-col bg-white shadow-2xl`}
      >
        {/* Translucent glass drawer header */}
        <header className="flex items-start justify-between gap-4 border-b border-[#E4E8F1] bg-white/85 px-6 py-4 backdrop-blur-xl">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#64748B]">
              <span className="uppercase tracking-wider text-[#4958C8]">
                {alert.domain.replace("_", " ")}
              </span>
              <span>·</span>
              <span className="tabular-nums">v{alert.version}</span>
              <span>·</span>
              <span>Rule {alert.rule_id}</span>
            </div>
            <h2
              id="ops-alert-drawer-title"
              className="mt-1 text-lg font-bold text-[#202B45]"
            >
              {alert.title}
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close alert details drawer"
            className="rounded-full border border-[#E4E8F1] bg-white p-2 text-[#202B45] transition hover:bg-[#F3F5FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4958C8]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Solid white scroll body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {conflictNotice ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-2xl border border-[#E6A23C]/55 bg-[#FFF2DA] p-4 text-xs font-semibold text-[#9A5B04]"
            >
              <RefreshCw className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{conflictNotice}</span>
            </div>
          ) : null}

          {errorMsg ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-[#E56E70]/55 bg-[#FCE9E5] p-4 text-xs font-semibold text-[#B91C1C]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          <section aria-label="Alert overview" className="space-y-3">
            <p className="text-sm leading-relaxed text-[#202B45]">{alert.summary}</p>
            <dl className="grid grid-cols-2 gap-3 rounded-2xl border border-[#E4E8F1] bg-[#F3F5FB]/60 p-4 text-xs">
              <div>
                <dt className="text-[#64748B]">Current Status</dt>
                <dd className="mt-0.5 font-bold uppercase text-[#202B45]">{alert.status}</dd>
              </div>
              <div>
                <dt className="text-[#64748B]">Occurrences</dt>
                <dd className="mt-0.5 font-bold text-[#202B45] tabular-nums">
                  {alert.occurrence_count}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B]">First Seen (IST)</dt>
                <dd className="mt-0.5 font-medium text-[#202B45]">
                  {formatIstDateTime(alert.first_seen_at)}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B]">Last Seen (IST)</dt>
                <dd className="mt-0.5 font-medium text-[#202B45]">
                  {formatIstDateTime(alert.last_seen_at)}
                </dd>
              </div>
            </dl>
          </section>

          {/* Structured Evidence Viewer (never raw HTML) */}
          <section aria-labelledby="ops-evidence-heading">
            <h3
              id="ops-evidence-heading"
              className="text-xs font-bold uppercase tracking-wider text-[#64748B]"
            >
              Supporting Evidence
            </h3>
            {evidenceEntries.length === 0 ? (
              <p className="mt-2 text-xs text-[#64748B]">No extra evidence fields recorded.</p>
            ) : (
              <div className="mt-2.5 space-y-2 rounded-2xl border border-[#E4E8F1] bg-white p-4">
                {evidenceEntries.map(([key, value]) => (
                  <div
                    key={key}
                    className="border-b border-[#E4E8F1] pb-2 last:border-b-0 last:pb-0"
                  >
                    <div className="flex items-baseline justify-between gap-3 text-xs">
                      <span className="font-semibold text-[#64748B]">
                        {key.replace(/_/g, " ")}
                      </span>
                      <span className="font-semibold text-[#202B45] tabular-nums">
                        {renderEvidenceValue(value)}
                      </span>
                    </div>
                    {Array.isArray(value) && value.length > 0 ? (
                      <ul className="mt-2 space-y-1 rounded-xl bg-[#F3F5FB] p-2.5 text-[11px] text-[#202B45]">
                        {value.slice(0, 10).map((item, idx) => (
                          <li key={idx} className="break-words">
                            {typeof item === "object" && item !== null
                              ? Object.entries(item as Record<string, unknown>)
                                  .map(([k, v]) => `${k}: ${String(v ?? "—")}`)
                                  .join(" · ")
                              : String(item)}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Related Alerts */}
          {alert.related_alert_ids.length > 0 ? (
            <section aria-labelledby="ops-related-heading">
              <h3
                id="ops-related-heading"
                className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#64748B]"
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Linked Review Prompts</span>
              </h3>
              <ul className="mt-2 space-y-2">
                {alert.related_alert_ids.map((relId) => {
                  const found = relatedAlerts.find((a) => a.id === relId);
                  return (
                    <li key={relId}>
                      <button
                        type="button"
                        disabled={!found || !onSelectRelated}
                        onClick={() => found && onSelectRelated?.(found.id)}
                        className="w-full rounded-xl border border-[#E4E8F1] bg-[#F3F5FB] px-3.5 py-2.5 text-left text-xs font-semibold text-[#202B45] transition hover:border-[#4958C8] disabled:cursor-default disabled:opacity-75"
                      >
                        {found ? found.title : `Alert ${relId.slice(0, 8)}…`}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {/* Action Workflow */}
          {isTerminal ? (
            <section className="rounded-2xl border border-[#16A085]/40 bg-[#DDF3E9]/60 p-4 text-xs">
              <p className="flex items-center gap-1.5 font-bold text-[#0F766E]">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Action Recorded ({alert.status})</span>
              </p>
              {alert.resolution_type ? (
                <p className="mt-1 text-[#202B45]">
                  Outcome: <strong>{alert.resolution_type.replace(/_/g, " ")}</strong>
                </p>
              ) : null}
              {alert.resolution_note ? (
                <p className="mt-1 text-[#202B45]">Note: {alert.resolution_note}</p>
              ) : null}
            </section>
          ) : canManage ? (
            <section
              aria-labelledby="ops-action-heading"
              className="space-y-4 rounded-2xl border border-[#E4E8F1] bg-[#F3F5FB]/60 p-4"
            >
              <h3
                id="ops-action-heading"
                className="text-xs font-bold uppercase tracking-wider text-[#202B45]"
              >
                Record Administrative Decision
              </h3>

              <div>
                <label
                  htmlFor="ops-resolution-type"
                  className="block text-xs font-semibold text-[#202B45]"
                >
                  Resolution Category (used when Resolving)
                </label>
                <select
                  id="ops-resolution-type"
                  value={resolutionType}
                  onChange={(e) =>
                    setResolutionType(e.target.value as OpsResolutionType)
                  }
                  disabled={submitting}
                  className="mt-1.5 w-full rounded-xl border border-[#E4E8F1] bg-white px-3 py-2 text-xs font-semibold text-[#202B45] focus:border-[#4958C8] focus:outline-none focus:ring-2 focus:ring-[#4958C8]/20"
                >
                  <option value="completed">Completed</option>
                  <option value="no_longer_applicable">No Longer Applicable</option>
                  <option value="false_positive">False Positive</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="ops-action-note"
                  className="block text-xs font-semibold text-[#202B45]"
                >
                  Administrative Note (required to Dismiss; max 500 chars)
                </label>
                <textarea
                  id="ops-action-note"
                  rows={3}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  disabled={submitting}
                  placeholder="Context, follow-up owner, or dismissal reason..."
                  className="mt-1.5 w-full rounded-xl border border-[#E4E8F1] bg-white px-3 py-2 text-xs text-[#202B45] placeholder:text-slate-400 focus:border-[#4958C8] focus:outline-none focus:ring-2 focus:ring-[#4958C8]/20"
                />
              </div>

              <div className="flex flex-wrap gap-2.5">
                {alert.status === "open" ? (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitTransition("acknowledge")}
                    className="rounded-full border border-[#4958C8]/40 bg-white px-4 py-2 text-xs font-semibold text-[#4958C8] transition hover:bg-[#4958C8] hover:text-white disabled:opacity-60"
                  >
                    Acknowledge
                  </button>
                ) : null}

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitTransition("resolve")}
                  className="rounded-full bg-[#16A085] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0F766E] disabled:opacity-60"
                >
                  {submitting ? "Saving..." : "Mark Resolved"}
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitTransition("dismiss")}
                  className="rounded-full border border-[#E56E70]/60 bg-white px-4 py-2 text-xs font-semibold text-[#B91C1C] transition hover:bg-[#FCE9E5] disabled:opacity-60"
                >
                  Dismiss
                </button>
              </div>
            </section>
          ) : (
            <p className="rounded-2xl border border-[#E4E8F1] bg-[#EEF2F6] p-4 text-xs font-medium text-[#475569]">
              Read-only access: alert lifecycle actions require principal or school office
              management permissions.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
