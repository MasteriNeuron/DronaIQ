"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  KeyRound,
  Mail,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  FamilyApiError,
  MAX_VERIFY_ATTEMPTS,
  famFetch,
  formatDateTime,
  humanize,
  remainingVerifyAttempts,
  validateSixDigitCode,
  type ContactChangeDetail,
  type ContactVerifyResult,
} from "@/app/admin/(console)/families/_lib/api";
import {
  FamilyAlert,
  FamilyCard,
  FamilyEmpty,
  FamilyField,
  FamilySkeleton,
  StatusPill,
  m4BtnGhost,
  m4BtnGold,
  m4Input,
  type PillTone,
} from "@/app/admin/(console)/families/_components/FamilyUI";

function statusTone(status: string): PillTone {
  if (status === "activated") return "ok";
  if (status === "awaiting_verification") return "gold";
  if (status === "pending_approval") return "warn";
  if (status === "rejected" || status === "cancelled" || status === "expired") return "bad";
  return "neutral";
}

export function ContactChangeVerifySection({
  initialRequestIds,
}: {
  initialRequestIds: string[];
}) {
  const [requestIds, setRequestIds] = useState<string[]>(initialRequestIds);
  const [records, setRecords] = useState<ContactChangeDetail[]>([]);
  const [loading, setLoading] = useState(initialRequestIds.length > 0);
  const [lookupId, setLookupId] = useState("");
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info" | "warn"; text: string } | null>(null);

  const loadAll = useCallback(async (ids: string[]) => {
    if (ids.length === 0) {
      setRecords([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const results = await Promise.all(
      ids.map(async (id) => {
        try {
          return await famFetch<ContactChangeDetail>(`/api/v1/family/guardians/contact-changes/${encodeURIComponent(id)}`);
        } catch {
          return null;
        }
      }),
    );
    setRecords(results.filter((r): r is ContactChangeDetail => r !== null));
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAll(requestIds);
    });
    return () => {
      active = false;
    };
  }, [loadAll, requestIds]);

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault();
    const id = lookupId.trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      setFeedback({ tone: "error", text: "Enter a valid contact-change request ID from your school notification." });
      return;
    }
    setFeedback(null);
    try {
      const detail = await famFetch<ContactChangeDetail>(`/api/v1/family/guardians/contact-changes/${encodeURIComponent(id)}`);
      setRequestIds((prev) => (prev.includes(detail.id) ? prev : [detail.id, ...prev]));
      setRecords((prev) => [detail, ...prev.filter((r) => r.id !== detail.id)]);
      setLookupId("");
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof FamilyApiError ? err.message : "Contact-change request not found.",
      });
    }
  };

  const handleVerify = async (e: FormEvent, record: ContactChangeDetail) => {
    e.preventDefault();
    const code = (codes[record.id] ?? "").trim();
    if (!validateSixDigitCode(code)) {
      setFeedback({ tone: "error", text: "Please enter the exact 6-digit verification code you received." });
      return;
    }
    setVerifyingId(record.id);
    setFeedback(null);
    try {
      const res = await famFetch<ContactVerifyResult>(
        `/api/v1/family/guardians/contact-changes/${encodeURIComponent(record.id)}/verify`,
        {
          method: "POST",
          body: JSON.stringify({ code }),
        },
      );
      if (res.verified) {
        setCodes((prev) => ({ ...prev, [record.id]: "" }));
        setFeedback({
          tone: "success",
          text: `Your new ${record.field} has been verified and activated on your guardian record.`,
        });
      } else if (res.reason === "mismatch") {
        const left = typeof res.attempts_left === "number" ? res.attempts_left : remainingVerifyAttempts(record.verify_attempts + 1);
        setFeedback({
          tone: left > 0 ? "warn" : "error",
          text:
            left > 0
              ? `That code did not match. You have ${left} ${left === 1 ? "attempt" : "attempts"} remaining.`
              : "Too many incorrect attempts. Contact the school principal to issue a fresh contact-change request.",
        });
      } else if (res.reason === "expired") {
        setFeedback({
          tone: "error",
          text: "This verification code has expired. Please ask the school principal to start a new request.",
        });
      } else if (res.reason === "too_many_attempts") {
        setFeedback({
          tone: "error",
          text: "Maximum verification attempts reached. Contact the school office to start a new request.",
        });
      } else {
        setFeedback({ tone: "error", text: "Verification could not be completed. Please check the code and try again." });
      }
      await loadAll(requestIds);
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof FamilyApiError ? err.message : "Could not verify the code. Please try again.",
      });
    } finally {
      setVerifyingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {feedback ? (
        <FamilyAlert tone={feedback.tone} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </FamilyAlert>
      ) : null}

      <FamilyCard
        title="Contact change verification"
        subtitle="When the school updates your phone number or email, confirm the 6-digit code sent to your new contact. Your current contact stays active until you verify."
        icon={<KeyRound className="h-4 w-4" />}
        action={
          <button type="button" onClick={() => void loadAll(requestIds)} className={m4BtnGhost} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      >
        {/* Optional lookup by request ID */}
        <form onSubmit={handleLookup} className="mb-5 flex flex-wrap items-end gap-2.5">
          <div className="min-w-[240px] flex-1">
            <FamilyField label="Open by request ID (optional)" hint="Paste a request ID from your school notice if it is not listed below.">
              <input
                className={`${m4Input} font-mono text-xs`}
                value={lookupId}
                onChange={(e) => setLookupId(e.target.value)}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              />
            </FamilyField>
          </div>
          <button type="submit" className={m4BtnGhost}>
            <Search className="h-4 w-4" />
            Load request
          </button>
        </form>

        {loading ? (
          <FamilySkeleton rows={3} />
        ) : records.length === 0 ? (
          <FamilyEmpty
            icon={<ShieldCheck className="h-5 w-5" />}
            title="No contact-change requests on your account"
            description="If you asked the school office to update your phone number or email, your request will appear here once submitted."
          />
        ) : (
          <div className="space-y-4">
            {records.map((rec) => {
              const attemptsLeft = remainingVerifyAttempts(rec.verify_attempts);
              const locked = attemptsLeft <= 0;
              const codeInput = codes[rec.id] ?? "";

              return (
                <div key={rec.id} className="rounded-2xl border border-slate-200/90 bg-white/95 p-5 shadow-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        {rec.field === "phone" ? (
                          <Phone className="h-4 w-4 text-adm-gold" />
                        ) : (
                          <Mail className="h-4 w-4 text-adm-gold" />
                        )}
                        <h3 className="font-sans text-sm font-semibold text-adm-navy">
                          {rec.field === "phone" ? "Phone number change" : "Email address change"}
                        </h3>
                        <StatusPill tone={statusTone(rec.status)}>{humanize(rec.status)}</StatusPill>
                      </div>
                      <p className="mt-1.5 font-mono text-xs text-slate-600">
                        {rec.old_value ?? "Current contact"} → <strong className="text-adm-navy">{rec.new_value}</strong>
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Requested {formatDateTime(rec.requested_at)} · Request expires {formatDateTime(rec.expires_at)}
                      </p>
                    </div>
                  </div>

                  {/* State-specific panels */}
                  {rec.status === "pending_approval" ? (
                    <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/75 px-3.5 py-3 text-xs text-amber-950">
                      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                      <div>
                        <p className="font-semibold">Awaiting second Principal approval</p>
                        <p className="mt-0.5">
                          Nothing has changed yet. Once a second Principal approves this request, a 6-digit verification code will be sent to your new {rec.field}. If you did not expect this change, contact the school immediately.
                        </p>
                      </div>
                    </div>
                  ) : rec.status === "awaiting_verification" ? (
                    <div className="mt-4 space-y-3.5 rounded-xl border border-amber-200/90 bg-gradient-to-br from-amber-50/60 to-white p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <p className="font-semibold text-adm-navy">
                          Enter the 6-digit verification code sent to {rec.new_value}
                        </p>
                        <span className="font-medium text-slate-600">
                          {attemptsLeft} of {MAX_VERIFY_ATTEMPTS} attempts remaining
                          {rec.code_expires_at ? ` · Code expires ${formatDateTime(rec.code_expires_at)}` : ""}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">
                        Check your {rec.field === "phone" ? "SMS messages on your new mobile number" : "inbox at your new email address"} and enter the 6-digit code below. Your old {rec.field} stays active until verification succeeds.
                      </p>

                      {locked ? (
                        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                          <span>Maximum verification attempts used (0 remaining). Ask the school office to cancel and create a new request.</span>
                        </div>
                      ) : (
                        <form onSubmit={(e) => void handleVerify(e, rec)} className="flex flex-wrap items-center gap-2.5">
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            value={codeInput}
                            onChange={(e) =>
                              setCodes((prev) => ({ ...prev, [rec.id]: e.target.value.replace(/\D/g, "").slice(0, 6) }))
                            }
                            placeholder="000000"
                            aria-label="6-digit verification code"
                            className={`${m4Input} w-44 text-center font-mono text-base font-semibold tracking-[0.35em]`}
                            required
                          />
                          <button
                            type="submit"
                            disabled={verifyingId === rec.id || !validateSixDigitCode(codeInput)}
                            className={m4BtnGold}
                          >
                            {verifyingId === rec.id ? "Verifying…" : "Verify & activate"}
                          </button>
                        </form>
                      )}
                    </div>
                  ) : rec.status === "activated" ? (
                    <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-3 text-xs text-emerald-950">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                      <div>
                        <p className="font-semibold">Contact updated and activated</p>
                        <p className="mt-0.5">
                          Verified and activated on {formatDateTime(rec.activated_at)}. Your guardian profile now uses {rec.new_value}.
                        </p>
                      </div>
                    </div>
                  ) : rec.status === "rejected" ? (
                    <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/80 px-3.5 py-3 text-xs text-rose-950">
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                      <div>
                        <p className="font-semibold">Request rejected by school leadership</p>
                        <p className="mt-0.5">Your original {rec.field} remains unchanged. Contact the school office if you still need an update.</p>
                      </div>
                    </div>
                  ) : rec.status === "cancelled" ? (
                    <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-700">
                      <Ban className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                      <div>
                        <p className="font-semibold">Request cancelled</p>
                        <p className="mt-0.5">This request was cancelled by the school office. Your original {rec.field} remains active.</p>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-3 text-xs text-rose-900">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                      <div>
                        <p className="font-semibold">Request expired</p>
                        <p className="mt-0.5">
                          The approval or verification window elapsed on {formatDateTime(rec.code_expires_at ?? rec.expires_at)}. Your original {rec.field} remains active; ask the school office to initiate a new request.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </FamilyCard>
    </div>
  );
}
