"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Info,
  RefreshCw,
  X,
} from "lucide-react";
import { PortalApiError } from "@/lib/portal/api";
import { formatIstDateTime } from "@/lib/portal/format";
import styles from "./AIWorkspace.module.css";
import { decideAiProposal } from "./api";
import type { AiActionProposal } from "./types";

export interface AIProposalDetailDrawerProps {
  proposal: AiActionProposal | null;
  canManage?: boolean;
  onClose: () => void;
  onProposalUpdated: (updated: AiActionProposal) => void;
  onConflictRefresh: () => Promise<void>;
}

export function AIProposalDetailDrawer(props: AIProposalDetailDrawerProps) {
  if (!props.proposal) {
    return null;
  }
  return (
    <AIProposalDetailDrawerInner
      key={props.proposal.id}
      {...props}
      proposal={props.proposal}
    />
  );
}

function AIProposalDetailDrawerInner({
  proposal,
  canManage = true,
  onClose,
  onProposalUpdated,
  onConflictRefresh,
}: Omit<AIProposalDetailDrawerProps, "proposal"> & {
  proposal: AiActionProposal;
}) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [onClose]);

  const isDraft = proposal.status === "draft";
  const payloadEntries = Object.entries(proposal.payload_json ?? {});

  async function submitDecision(decision: "approve" | "dismiss") {
    if (!proposal || submitting || !isDraft || !canManage) return;
    setSubmitting(true);
    setErrorMsg(null);
    setConflictNotice(null);

    const trimmedNote = note.trim();
    try {
      const updated = await decideAiProposal(proposal.id, {
        decision,
        ...(trimmedNote ? { note: trimmedNote } : {}),
      });
      onProposalUpdated(updated);
      setNote("");
    } catch (err) {
      if (err instanceof PortalApiError && err.status === 409) {
        setConflictNotice(
          "This proposal was already decided by another reviewer. Refreshing latest state..."
        );
        await onConflictRefresh();
      } else if (err instanceof PortalApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("Unable to record proposal decision right now.");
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
      aria-labelledby="ai-proposal-drawer-title"
    >
      <div
        className={`${styles.drawerSlide} flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl`}
      >
        <header className="flex items-start justify-between gap-4 border-b border-[#E4E8F1] bg-white/85 px-6 py-4 backdrop-blur-xl">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#64748B]">
              <span className="uppercase tracking-wider text-[#4958C8]">
                {proposal.proposal_type.replace(/_/g, " ")}
              </span>
              <span>·</span>
              <span className="uppercase">{proposal.status}</span>
            </div>
            <h2
              id="ai-proposal-drawer-title"
              className="mt-1 text-lg font-bold text-[#202B45]"
            >
              {proposal.title}
            </h2>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close proposal inspector drawer"
            className="rounded-full border border-[#E4E8F1] bg-white p-2 text-[#202B45] transition hover:bg-[#F3F5FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4958C8]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Mandatory honesty banner */}
          <div className="flex items-start gap-2.5 rounded-2xl border border-[#35BDD0]/50 bg-[#E7F6FC] p-4 text-xs text-[#0E7490]">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="font-medium leading-relaxed">
              Approving records your decision only. It does not automatically publish
              circulars, send messages, or modify school records.
            </p>
          </div>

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

          <section aria-labelledby="ai-proposal-body-heading">
            <h3
              id="ai-proposal-body-heading"
              className="text-xs font-bold uppercase tracking-wider text-[#64748B]"
            >
              Draft Content
            </h3>
            <div className="mt-2 rounded-2xl border border-[#E4E8F1] bg-white p-4 whitespace-pre-line text-sm leading-relaxed text-[#202B45]">
              {proposal.body}
            </div>
          </section>

          {payloadEntries.length > 0 ? (
            <section aria-labelledby="ai-proposal-payload-heading">
              <h3
                id="ai-proposal-payload-heading"
                className="text-xs font-bold uppercase tracking-wider text-[#64748B]"
              >
                Structured Payload Metadata
              </h3>
              <dl className="mt-2 grid gap-2.5 rounded-2xl border border-[#E4E8F1] bg-[#F3F5FB]/60 p-4 text-xs sm:grid-cols-2">
                {payloadEntries.map(([key, val]) => (
                  <div key={key}>
                    <dt className="font-semibold text-[#64748B]">
                      {key.replace(/_/g, " ")}
                    </dt>
                    <dd className="mt-0.5 font-medium text-[#202B45] break-words">
                      {Array.isArray(val)
                        ? val.map(String).join(", ")
                        : String(val ?? "—")}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}

          {proposal.citations_json.length > 0 ? (
            <section aria-labelledby="ai-proposal-citations-heading">
              <h3
                id="ai-proposal-citations-heading"
                className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#64748B]"
              >
                <BookOpen className="h-3.5 w-3.5 text-[#4958C8]" aria-hidden="true" />
                <span>Supporting Citations ({proposal.citations_json.length})</span>
              </h3>
              <ul className="mt-2 space-y-2">
                {proposal.citations_json.map((cit, i) => (
                  <li
                    key={`${cit.source_id}-${i}`}
                    className="rounded-xl border border-[#E4E8F1] bg-white p-3 text-xs"
                  >
                    <p className="font-bold text-[#202B45]">{cit.title}</p>
                    <p className="mt-0.5 text-[#64748B]">{cit.excerpt}</p>
                    {cit.as_of ? (
                      <p className="mt-1 text-[11px] text-[#64748B]">As of: {cit.as_of}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <dl className="grid grid-cols-2 gap-3 rounded-2xl border border-[#E4E8F1] bg-[#F3F5FB]/60 p-4 text-xs">
            <div>
              <dt className="text-[#64748B]">Created (IST)</dt>
              <dd className="mt-0.5 font-medium text-[#202B45]">
                {formatIstDateTime(proposal.created_at)}
              </dd>
            </div>
            <div>
              <dt className="text-[#64748B]">Reviewed (IST)</dt>
              <dd className="mt-0.5 font-medium text-[#202B45]">
                {proposal.reviewed_at ? formatIstDateTime(proposal.reviewed_at) : "Pending"}
              </dd>
            </div>
          </dl>

          {!isDraft ? (
            <div className="rounded-2xl border border-[#16A085]/40 bg-[#DDF3E9]/60 p-4 text-xs">
              <p className="flex items-center gap-1.5 font-bold text-[#0F766E]">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Decision Recorded: {proposal.status.toUpperCase()}</span>
              </p>
              {proposal.review_note ? (
                <p className="mt-1 text-[#202B45]">Review note: {proposal.review_note}</p>
              ) : null}
            </div>
          ) : canManage ? (
            <section
              aria-labelledby="ai-proposal-decision-heading"
              className="space-y-4 rounded-2xl border border-[#E4E8F1] bg-[#F3F5FB]/60 p-4"
            >
              <h3
                id="ai-proposal-decision-heading"
                className="text-xs font-bold uppercase tracking-wider text-[#202B45]"
              >
                Record Proposal Decision
              </h3>

              <div>
                <label
                  htmlFor="ai-proposal-note"
                  className="block text-xs font-semibold text-[#202B45]"
                >
                  Reviewer Note (Optional, max 500 chars)
                </label>
                <textarea
                  id="ai-proposal-note"
                  rows={3}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  disabled={submitting}
                  placeholder="Optional administrative feedback or reason..."
                  className="mt-1.5 w-full rounded-xl border border-[#E4E8F1] bg-white px-3 py-2 text-xs text-[#202B45] placeholder:text-slate-400 focus:border-[#4958C8] focus:outline-none focus:ring-2 focus:ring-[#4958C8]/20"
                />
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitDecision("approve")}
                  className="rounded-full bg-[#16A085] px-5 py-2 text-xs font-semibold text-white transition hover:bg-[#0F766E] disabled:opacity-60"
                >
                  {submitting ? "Recording..." : "Approve"}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitDecision("dismiss")}
                  className="rounded-full border border-[#E56E70]/60 bg-white px-5 py-2 text-xs font-semibold text-[#B91C1C] transition hover:bg-[#FCE9E5] disabled:opacity-60"
                >
                  Dismiss
                </button>
              </div>
            </section>
          ) : (
            <p className="rounded-2xl border border-[#E4E8F1] bg-[#EEF2F6] p-4 text-xs font-medium text-[#475569]">
              Read-only view: approving or dismissing requires principal or school office review
              permissions.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
