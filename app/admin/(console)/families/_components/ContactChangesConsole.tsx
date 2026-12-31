"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Ban,
  CheckCircle2,
  Clock,
  Eye,
  KeyRound,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  CONTACT_CHANGE_STATUSES,
  FamilyApiError,
  MAX_VERIFY_ATTEMPTS,
  canCancelContactChange,
  canDecideContactChange,
  famFetch,
  formatDateTime,
  humanize,
  isPrincipalRole,
  labelOf,
  remainingVerifyAttempts,
  validateContactChangeInput,
  type ContactChangeDetail,
  type ContactChangeField,
  type ContactChangeRow,
  type ContactChangeStatus,
} from "../_lib/api";
import type { FamilyDirectory } from "../_lib/directory";
import {
  FamilyAlert,
  FamilyCard,
  FamilyEmpty,
  FamilyField,
  FamilyModal,
  FamilySkeleton,
  FamilyStat,
  FamilyTable,
  FamilyTd,
  StatusPill,
  m4BtnDanger,
  m4BtnDangerSolid,
  m4BtnGhost,
  m4BtnGold,
  m4BtnPrimary,
  m4Input,
  type PillTone,
} from "./FamilyUI";

function contactStatusTone(status: ContactChangeStatus | string): PillTone {
  switch (status) {
    case "activated":
      return "ok";
    case "pending_approval":
      return "warn";
    case "awaiting_verification":
      return "gold";
    case "rejected":
    case "cancelled":
    case "expired":
      return "bad";
    default:
      return "neutral";
  }
}

export function ContactChangesConsole({
  role,
  currentUserId,
  directory,
}: {
  role: string;
  currentUserId: string;
  directory: FamilyDirectory;
}) {
  const canManage = isPrincipalRole(role);
  const [items, setItems] = useState<ContactChangeRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [guardianFilter, setGuardianFilter] = useState<string>("");

  // Request modal
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [reqGuardianId, setReqGuardianId] = useState("");
  const [reqField, setReqField] = useState<ContactChangeField>("phone");
  const [reqNewValue, setReqNewValue] = useState("");
  const [reqReason, setReqReason] = useState("");

  // Decision modal (approve / reject)
  const [decisionTarget, setDecisionTarget] = useState<{ row: ContactChangeRow; mode: "approve" | "reject" } | null>(null);
  const [decisionNote, setDecisionNote] = useState("");

  // Cancel modal
  const [cancelTarget, setCancelTarget] = useState<ContactChangeRow | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  // Detail & timeline modal
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<ContactChangeDetail | null>(null);

  const activeLoginGuardians = useMemo(
    () => directory.guardians.filter((g) => g.status === "active" && Boolean(g.user_id)),
    [directory.guardians],
  );

  const guardianById = useMemo(
    () => new Map(directory.guardians.map((g) => [g.id, g])),
    [directory.guardians],
  );

  const loadRequests = useCallback(async () => {
    if (!canManage) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams({ limit: "100", offset: "0" });
      if (statusFilter) sp.set("status", statusFilter);
      if (guardianFilter) sp.set("guardian_id", guardianFilter);
      const res = await famFetch<{ items: ContactChangeRow[]; total: number }>(
        `/api/v1/family/guardians/contact-changes?${sp.toString()}`,
      );
      setItems(res.items ?? []);
      setTotal(res.total ?? (res.items?.length ?? 0));
    } catch (err) {
      setError(err instanceof FamilyApiError ? err.message : "Could not load contact-change requests.");
    } finally {
      setLoading(false);
    }
  }, [canManage, statusFilter, guardianFilter]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadRequests();
    });
    return () => {
      active = false;
    };
  }, [loadRequests]);

  const openDetail = async (id: string) => {
    setDetailLoading(true);
    setDetail(null);
    try {
      const res = await famFetch<ContactChangeDetail>(`/api/v1/family/guardians/contact-changes/${encodeURIComponent(id)}`);
      setDetail(res);
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof FamilyApiError ? err.message : "Could not load contact-change timeline.",
      });
    } finally {
      setDetailLoading(false);
    }
  };

  const handleRequestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const guardian = guardianById.get(reqGuardianId);
    if (!guardian) {
      setFeedback({ tone: "error", text: "Select an active guardian with a bound login." });
      return;
    }
    if (!guardian.updated_at) {
      setFeedback({
        tone: "error",
        text: "Guardian version timestamp is missing. Refresh the page and try again.",
      });
      return;
    }
    const validationError = validateContactChangeInput({
      field: reqField,
      new_value: reqNewValue,
      reason: reqReason,
    });
    if (validationError) {
      setFeedback({ tone: "error", text: validationError });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/${encodeURIComponent(guardian.id)}/contact-changes`, {
        method: "POST",
        body: JSON.stringify({
          field: reqField,
          new_value: reqField === "email" ? reqNewValue.trim().toLowerCase() : reqNewValue.trim(),
          reason: reqReason.trim(),
          expected_updated_at: guardian.updated_at,
        }),
      });
      setShowRequestModal(false);
      setReqGuardianId("");
      setReqNewValue("");
      setReqReason("");
      setFeedback({
        tone: "success",
        text: "Contact-change request submitted. The guardian's existing contact has been notified, and a different Principal must approve before verification.",
      });
      await loadRequests();
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof FamilyApiError ? err.message : "Could not submit contact-change request.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecisionSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!decisionTarget) return;
    const { row, mode } = decisionTarget;
    const guard = canDecideContactChange(row, currentUserId);
    if (!guard.allowed) {
      setFeedback({ tone: "error", text: guard.reason ?? "You cannot decide this request." });
      return;
    }
    if (decisionNote.trim().length < 3 || decisionNote.trim().length > 300) {
      setFeedback({ tone: "error", text: "Enter a decision note of 3–300 characters." });
      return;
    }
    const expected = row.guardian_updated_at ?? row.base_updated_at;
    if (!expected) {
      setFeedback({ tone: "error", text: "Missing guardian concurrency timestamp. Refresh and try again." });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await famFetch<{ status: string }>(
        `/api/v1/family/guardians/contact-changes/${encodeURIComponent(row.id)}/decision`,
        {
          method: "POST",
          body: JSON.stringify({
            decision: mode,
            note: decisionNote.trim(),
            expected_updated_at: expected,
          }),
        },
      );
      setDecisionTarget(null);
      setDecisionNote("");
      setFeedback({
        tone: "success",
        text:
          res.status === "awaiting_verification"
            ? "Request approved. A 6-digit verification code has been queued to the guardian's new contact channel (never exposed in the console)."
            : res.status === "expired"
              ? "This request had already expired and is now closed."
              : "Contact-change request rejected and requester notified.",
      });
      await loadRequests();
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof FamilyApiError ? err.message : "Could not record decision.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    if (cancelReason.trim().length < 3 || cancelReason.trim().length > 300) {
      setFeedback({ tone: "error", text: "Enter a cancellation reason of 3–300 characters." });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/contact-changes/${encodeURIComponent(cancelTarget.id)}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: cancelReason.trim() }),
      });
      setCancelTarget(null);
      setCancelReason("");
      setFeedback({
        tone: "info",
        text: "Contact-change request cancelled. Any pending verification code has been invalidated.",
      });
      await loadRequests();
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof FamilyApiError ? err.message : "Could not cancel contact-change request.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const stats = useMemo(() => {
    const pending = items.filter((i) => i.status === "pending_approval").length;
    const awaiting = items.filter((i) => i.status === "awaiting_verification").length;
    const activated = items.filter((i) => i.status === "activated").length;
    const closed = items.filter((i) => i.status === "rejected" || i.status === "cancelled" || i.status === "expired").length;
    return { pending, awaiting, activated, closed };
  }, [items]);

  const selectedReqGuardian = guardianById.get(reqGuardianId);

  return (
    <div className="space-y-6">
      {!canManage ? (
        <FamilyAlert tone="warn">
          Maker-checker guardian contact changes are restricted to the <strong>Principal</strong> role. Office staff may update contacts directly only for guardians without an active parent login in <strong>Guardians &amp; Households</strong>.
        </FamilyAlert>
      ) : null}

      {feedback ? (
        <FamilyAlert tone={feedback.tone} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </FamilyAlert>
      ) : null}
      {error ? <FamilyAlert tone="error">{error}</FamilyAlert> : null}

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <FamilyStat
          label="Pending Approval"
          value={stats.pending}
          hint="Awaiting a second Principal"
          icon={<Clock className="h-4 w-4" />}
          tone={stats.pending > 0 ? "warn" : "default"}
        />
        <FamilyStat
          label="Awaiting Verification"
          value={stats.awaiting}
          hint="6-digit code sent to new contact"
          icon={<KeyRound className="h-4 w-4" />}
          tone="gold"
        />
        <FamilyStat
          label="Activated"
          value={stats.activated}
          hint="Verified & updated by guardian"
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="ok"
        />
        <FamilyStat
          label="Closed / Declined"
          value={stats.closed}
          hint={`${total} total requests tracked`}
          icon={<XCircle className="h-4 w-4" />}
          tone="default"
        />
      </div>

      {/* Main Queue Card */}
      <FamilyCard
        title="Guardian contact-change queue"
        subtitle="Maker-checker workflow for guardians with an active login: Principal A requests → old contact notified → Principal B approves → guardian enters 6-digit code sent to new contact."
        icon={<ShieldCheck className="h-4 w-4" />}
        action={
          <>
            <button type="button" onClick={() => void loadRequests()} className={m4BtnGhost} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            {canManage ? (
              <button type="button" onClick={() => setShowRequestModal(true)} className={m4BtnGold}>
                <Plus className="h-4 w-4" />
                Request contact change
              </button>
            ) : null}
          </>
        }
      >
        <div className="mb-4 flex flex-wrap items-center gap-2.5">
          <select
            className={`${m4Input} w-auto min-w-[180px]`}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by request status"
          >
            <option value="">All statuses</option>
            {CONTACT_CHANGE_STATUSES.map((st) => (
              <option key={st} value={st}>
                {humanize(st)}
              </option>
            ))}
          </select>
          <select
            className={`${m4Input} w-auto min-w-[220px]`}
            value={guardianFilter}
            onChange={(e) => setGuardianFilter(e.target.value)}
            aria-label="Filter by guardian"
          >
            <option value="">All guardians</option>
            {activeLoginGuardians.map((g) => (
              <option key={g.id} value={g.id}>
                {g.full_name}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <FamilySkeleton rows={4} />
        ) : !canManage ? (
          <FamilyEmpty
            icon={<ShieldAlert className="h-5 w-5" />}
            title="Principal approval required"
            description="Sign in with a Principal account to submit, review, approve, or cancel guardian contact-change requests."
          />
        ) : items.length === 0 ? (
          <FamilyEmpty
            icon={<KeyRound className="h-5 w-5" />}
            title="No contact-change requests"
            description="Start a maker-checker request whenever a guardian with an active parent portal login needs their phone or email updated."
            action={
              <button type="button" onClick={() => setShowRequestModal(true)} className={m4BtnPrimary}>
                <Plus className="h-4 w-4" />
                Request contact change
              </button>
            }
          />
        ) : (
          <FamilyTable
            head={[
              "Guardian",
              "Contact Change",
              "Reason & Status",
              "Verification & Expiry",
              "Actions",
            ]}
          >
            {items.map((row) => {
              const decideGuard = canDecideContactChange(row, currentUserId);
              const isSelfRequest = row.requested_by === currentUserId;
              const canCancel = canCancelContactChange(row.status);
              const attemptsLeft = remainingVerifyAttempts(row.verify_attempts);

              return (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  <FamilyTd>
                    <p className="font-semibold text-adm-navy">{labelOf(directory.guardianLabels, row.guardian_id)}</p>
                    <p className="mt-0.5 text-xs text-slate-500">Requested {formatDateTime(row.requested_at)}</p>
                    {isSelfRequest ? (
                      <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200/80">
                        Requested by you
                      </span>
                    ) : null}
                  </FamilyTd>
                  <FamilyTd>
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {row.field === "phone" ? <Phone className="h-3.5 w-3.5 text-adm-gold" /> : <Mail className="h-3.5 w-3.5 text-adm-gold" />}
                      {row.field}
                    </div>
                    <p className="mt-1 font-mono text-xs text-slate-500 line-through">{row.old_value ?? "None"}</p>
                    <p className="font-mono text-xs font-semibold text-adm-navy">{row.new_value}</p>
                  </FamilyTd>
                  <FamilyTd>
                    <StatusPill tone={contactStatusTone(row.status)}>{humanize(row.status)}</StatusPill>
                    {row.reason ? <p className="mt-1.5 max-w-xs text-xs text-slate-600">{row.reason}</p> : null}
                    {row.decision_note ? (
                      <p className="mt-1 max-w-xs text-[11px] text-slate-500">Decision note: {row.decision_note}</p>
                    ) : null}
                  </FamilyTd>
                  <FamilyTd>
                    {row.status === "awaiting_verification" ? (
                      <div className="space-y-1 text-xs">
                        <p className="font-medium text-adm-navy">
                          {attemptsLeft} of {MAX_VERIFY_ATTEMPTS} attempts left
                        </p>
                        <p className="text-slate-500">Expires {formatDateTime(row.expires_at)}</p>
                      </div>
                    ) : row.status === "activated" ? (
                      <div className="space-y-1 text-xs">
                        <p className="font-medium text-emerald-700">Activated</p>
                        <p className="text-slate-500">{formatDateTime(row.activated_at)}</p>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">Expires {formatDateTime(row.expires_at)}</p>
                    )}
                  </FamilyTd>
                  <FamilyTd>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void openDetail(row.id)}
                        className={`${m4BtnGhost} px-2.5 py-1.5 text-xs`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Details
                      </button>

                      {row.status === "pending_approval" ? (
                        decideGuard.allowed ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setDecisionTarget({ row, mode: "approve" });
                                setDecisionNote("");
                              }}
                              className={`${m4BtnPrimary} px-2.5 py-1.5 text-xs`}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDecisionTarget({ row, mode: "reject" });
                                setDecisionNote("");
                              }}
                              className={`${m4BtnDanger} px-2.5 py-1.5 text-xs`}
                            >
                              Reject
                            </button>
                          </>
                        ) : (
                          <span
                            title={decideGuard.reason}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50/80 px-2 py-1 text-[11px] font-medium text-amber-900"
                          >
                            <ShieldAlert className="h-3 w-3 shrink-0" />
                            Needs another Principal
                          </span>
                        )
                      ) : null}

                      {canCancel ? (
                        <button
                          type="button"
                          onClick={() => {
                            setCancelTarget(row);
                            setCancelReason("");
                          }}
                          className={`${m4BtnDanger} px-2.5 py-1.5 text-xs`}
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Cancel
                        </button>
                      ) : null}
                    </div>
                  </FamilyTd>
                </tr>
              );
            })}
          </FamilyTable>
        )}
      </FamilyCard>

      {/* Request Contact Change Modal */}
      {showRequestModal ? (
        <FamilyModal
          title="Request guardian contact change"
          subtitle="Starts maker-checker approval for a guardian with an active parent login. Existing contact stays active until approved and verified."
          onClose={() => setShowRequestModal(false)}
        >
          <form onSubmit={handleRequestSubmit} className="space-y-4">
            <FamilyField
              label="Guardian (active login) *"
              hint="Only active guardians with a bound parent login appear here. Guardians without a login can be edited directly in Guardians & Households."
            >
              <select className={m4Input} value={reqGuardianId} onChange={(e) => setReqGuardianId(e.target.value)} required>
                <option value="">Select guardian…</option>
                {activeLoginGuardians.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name} {g.phone ? `· ${g.phone}` : ""} {g.email ? `· ${g.email}` : ""}
                  </option>
                ))}
              </select>
            </FamilyField>

            {selectedReqGuardian ? (
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5 text-xs text-slate-600">
                Current phone: <strong className="font-mono text-adm-navy">{selectedReqGuardian.phone ?? "None"}</strong> · Current email:{" "}
                <strong className="font-mono text-adm-navy">{selectedReqGuardian.email ?? "None"}</strong>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Contact field *">
                <select className={m4Input} value={reqField} onChange={(e) => setReqField(e.target.value as ContactChangeField)}>
                  <option value="phone">Phone number (+91)</option>
                  <option value="email">Email address</option>
                </select>
              </FamilyField>
              <FamilyField
                label={reqField === "phone" ? "New phone number *" : "New email address *"}
                hint={reqField === "phone" ? "Format: +919876543210" : "Guardian will verify via 6-digit code"}
              >
                <input
                  type={reqField === "email" ? "email" : "tel"}
                  className={m4Input}
                  value={reqNewValue}
                  onChange={(e) => setReqNewValue(e.target.value)}
                  placeholder={reqField === "phone" ? "+919876543210" : "parent@example.com"}
                  required
                />
              </FamilyField>
            </div>

            <FamilyField label="Mandatory reason *" hint="5–300 characters explaining why this contact change is requested">
              <textarea
                className={`${m4Input} min-h-[84px]`}
                value={reqReason}
                onChange={(e) => setReqReason(e.target.value)}
                minLength={5}
                maxLength={300}
                placeholder="e.g. Guardian submitted signed request at school office after changing mobile SIM."
                required
              />
            </FamilyField>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowRequestModal(false)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m4BtnPrimary}>
                {submitting ? "Submitting…" : "Submit request"}
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* Approve / Reject Modal */}
      {decisionTarget ? (
        <FamilyModal
          title={decisionTarget.mode === "approve" ? "Approve contact-change request" : "Reject contact-change request"}
          subtitle={
            decisionTarget.mode === "approve"
              ? "Approving queues a 6-digit verification code to the guardian's new contact channel. The code is never shown in this console."
              : "Rejecting closes the request and notifies the requesting Principal."
          }
          onClose={() => setDecisionTarget(null)}
        >
          <form onSubmit={handleDecisionSubmit} className="space-y-4">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5 text-xs text-slate-700">
              <p className="font-semibold text-adm-navy">
                {labelOf(directory.guardianLabels, decisionTarget.row.guardian_id)} · {decisionTarget.row.field.toUpperCase()}
              </p>
              <p className="mt-1 font-mono">
                {decisionTarget.row.old_value ?? "None"} → <strong>{decisionTarget.row.new_value}</strong>
              </p>
              <p className="mt-1 text-slate-500">Requester reason: {decisionTarget.row.reason}</p>
            </div>
            <FamilyField label="Decision note *" hint="3–300 characters recorded to the immutable audit trail">
              <textarea
                className={`${m4Input} min-h-[84px]`}
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
                minLength={3}
                maxLength={300}
                placeholder={
                  decisionTarget.mode === "approve"
                    ? "e.g. Verified signed parent letter and ID proof at front desk."
                    : "e.g. Guardian could not confirm change during callback."
                }
                required
              />
            </FamilyField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setDecisionTarget(null)} className={m4BtnGhost}>
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className={decisionTarget.mode === "approve" ? m4BtnPrimary : m4BtnDangerSolid}
              >
                {submitting ? "Saving…" : decisionTarget.mode === "approve" ? "Confirm approval" : "Confirm rejection"}
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* Cancel Modal */}
      {cancelTarget ? (
        <FamilyModal
          title="Cancel contact-change request"
          subtitle="Cancelling immediately invalidates any unverified code and keeps the guardian's original contact active."
          onClose={() => setCancelTarget(null)}
        >
          <form onSubmit={handleCancelSubmit} className="space-y-4">
            <FamilyField label="Cancellation reason *" hint="3–300 characters">
              <textarea
                className={`${m4Input} min-h-[84px]`}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                minLength={3}
                maxLength={300}
                placeholder="e.g. Entered wrong digit in new phone number; will re-submit."
                required
              />
            </FamilyField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCancelTarget(null)} className={m4BtnGhost}>
                Keep open
              </button>
              <button type="submit" disabled={submitting} className={m4BtnDangerSolid}>
                {submitting ? "Cancelling…" : "Cancel request"}
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* Detail & Append-only Audit Timeline Modal */}
      {detailLoading || detail ? (
        <FamilyModal
          title="Contact-change audit timeline"
          subtitle="Append-only lifecycle events and verification status (verification codes are never exposed)."
          onClose={() => {
            setDetail(null);
            setDetailLoading(false);
          }}
        >
          {detailLoading ? (
            <FamilySkeleton rows={4} />
          ) : detail ? (
            <div className="space-y-4">
              <div className="grid gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 p-4 text-xs sm:grid-cols-2">
                <div>
                  <span className="text-slate-500">Status</span>
                  <div className="mt-1">
                    <StatusPill tone={contactStatusTone(detail.status)}>{humanize(detail.status)}</StatusPill>
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Verification attempts</span>
                  <p className="mt-1 font-semibold text-adm-navy">
                    {detail.verify_attempts} used · {remainingVerifyAttempts(detail.verify_attempts)} of {MAX_VERIFY_ATTEMPTS} remaining
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Old → New ({detail.field})</span>
                  <p className="mt-1 font-mono text-adm-navy">
                    {detail.old_value ?? "None"} → <strong>{detail.new_value}</strong>
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Expiry</span>
                  <p className="mt-1 text-slate-700">
                    Request: {formatDateTime(detail.expires_at)}
                    {detail.code_expires_at ? ` · Code: ${formatDateTime(detail.code_expires_at)}` : ""}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Event history</p>
                {detail.events.length === 0 ? (
                  <p className="text-xs text-slate-500">No events recorded yet.</p>
                ) : (
                  <ol className="space-y-2">
                    {detail.events.map((ev) => (
                      <li key={ev.id} className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-adm-navy">{humanize(ev.kind)}</span>
                          <span className="text-slate-500">{formatDateTime(ev.created_at)}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
          ) : null}
        </FamilyModal>
      ) : null}
    </div>
  );
}
