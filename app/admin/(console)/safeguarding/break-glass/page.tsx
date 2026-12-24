"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  deriveM34Capabilities,
  formatDateTime,
  generateIdempotencyKey,
  m34SafeguardingApi,
  m34SupportApi,
  M34ApiError,
  shortId,
  type MyDuty,
  type PendingBreakGlass,
} from "../../student-support/_lib/api";
import {
  SgDutyStrip,
  SgEmptyState,
  SgErrorBanner,
  SgNoticeBanner,
  SgPanel,
} from "../_components/SafeguardingUI";

export default function SafeguardingBreakGlassPage() {
  const [duties, setDuties] = useState<MyDuty[]>([]);
  const [pending, setPending] = useState<PendingBreakGlass[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Request Break-Glass form (Principal / Super Admin only)
  const [caseId, setCaseId] = useState("");
  const [hours, setHours] = useState(2);
  const [reason, setReason] = useState("");
  const [idemKey, setIdemKey] = useState(() => generateIdempotencyKey("sg-bg"));
  const [grantedSession, setGrantedSession] = useState<{
    id: string;
    caseId: string;
    expires_at: string;
  } | null>(null);

  // Review notes per pending break-glass entry
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const me = await m34SupportApi.myDuties();
      setDuties(me);
      const caps = deriveM34Capabilities(me);
      if (caps.canReviewBreakGlass) {
        const list = await m34SafeguardingApi.pendingBreakGlass();
        setPending(list);
      } else {
        setPending([]);
      }
    } catch (e) {
      setError(e instanceof M34ApiError ? e.message : "Unable to load break-glass queue.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const caps = deriveM34Capabilities(duties);

  async function handleRequest(e: React.FormEvent) {
    e.preventDefault();
    if (hours < 1 || hours > 4) {
      setError("Break-glass duration must be between 1 and 4 hours.");
      return;
    }
    if (reason.trim().length < 20) {
      setError("Break-glass justification must be at least 20 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await m34SafeguardingApi.requestBreakGlass(caseId.trim(), {
        reason: reason.trim(),
        hours,
        idempotency_key: idemKey,
      });
      setGrantedSession({ id: res.id, caseId: caseId.trim(), expires_at: res.expires_at });
      setNotice(
        `Read-only break-glass granted until ${formatDateTime(res.expires_at)}. Safeguarding leads have been alerted and a different safeguarding lead must review this access.`,
      );
      setReason("");
      setIdemKey(generateIdempotencyKey("sg-bg"));
    } catch (err) {
      setError(
        err instanceof M34ApiError && err.status === 403
          ? "Not permitted. Only a principal or super admin covering the case campus (and neither the subject nor the reporter) may request break-glass."
          : err instanceof M34ApiError
            ? err.message
            : "Break-glass request failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleReview(bgId: string) {
    const note = (reviewNotes[bgId] || "").trim();
    if (note.length < 5) {
      setError("A review note of at least 5 characters is required.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await m34SafeguardingApi.reviewBreakGlass(bgId, { note });
      setNotice("Break-glass reviewed and emergency access terminated immediately.");
      await load();
    } catch (err) {
      setError(
        err instanceof M34ApiError && err.status === 403
          ? "Not permitted. Break-glass must be reviewed by a different Safeguarding Lead (self-review is refused and audited)."
          : err instanceof M34ApiError
            ? err.message
            : "Review failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sg-stack">
      <SgDutyStrip duties={duties} />
      <SgErrorBanner message={error} />
      <SgNoticeBanner message={notice} />

      <div className="sg-banner sg-banner-glass">
        <strong>Strict Break-Glass Policy:</strong> Break-glass emergency access is strictly <strong>read-only</strong>, limited to <strong>one single case</strong>, and expires after <strong>1 to 4 hours</strong>. It cannot be used by the subject or reporter of a concern, alerts all campus safeguarding leads immediately, writes <code className="sg-mono">case.breakglass_opened</code> to <code className="sg-mono">sg_audit</code>, and must be reviewed by a <strong>different Safeguarding Lead</strong> (review ends access at once).
      </div>

      {grantedSession ? (
        <SgPanel title="Active Break-Glass Session" subtitle={`Expires at ${formatDateTime(grantedSession.expires_at)}`}>
          <div className="sg-row-actions">
            <span className="sg-badge sg-badge-glass">Read-Only · Single Case</span>
            <Link
              href={`/admin/safeguarding/cases/${encodeURIComponent(grantedSession.caseId)}`}
              className="sg-btn sg-btn-primary sg-btn-sm"
            >
              Open Case (Read-Only)
            </Link>
          </div>
        </SgPanel>
      ) : null}

      <SgPanel
        title="Request Single-Case Break-Glass Access (Principal / Super Admin Only)"
        subtitle={`Idempotency Key: ${idemKey}`}
      >
        <form onSubmit={(e) => void handleRequest(e)} className="sg-stack">
          <div className="sg-form-grid">
            <div className="sg-field">
              <label className="sg-label" htmlFor="bg-case-id">
                Target Case UUID *
              </label>
              <input
                id="bg-case-id"
                required
                className="sg-input"
                placeholder="Single safeguarding case UUID"
                value={caseId}
                onChange={(e) => setCaseId(e.target.value)}
              />
            </div>
            <div className="sg-field">
              <label className="sg-label" htmlFor="bg-hours">
                Duration (1 to 4 hours max) *
              </label>
              <select
                id="bg-hours"
                className="sg-select"
                value={hours}
                onChange={(e) => setHours(Number(e.target.value))}
              >
                <option value={1}>1 hour (read-only)</option>
                <option value={2}>2 hours (read-only)</option>
                <option value={3}>3 hours (read-only)</option>
                <option value={4}>4 hours (maximum, read-only)</option>
              </select>
            </div>
          </div>

          <div className="sg-field">
            <label className="sg-label" htmlFor="bg-reason">
              Written Justification (minimum 20 characters, max 400) *
            </label>
            <textarea
              id="bg-reason"
              required
              minLength={20}
              maxLength={400}
              className="sg-textarea"
              placeholder="Explain the urgent governance reason requiring temporary read-only access to this single case…"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>

          <div className="sg-row-actions">
            <button type="submit" className="sg-btn sg-btn-gold" disabled={busy}>
              {busy ? "Requesting…" : "Request Read-Only Break-Glass"}
            </button>
          </div>
        </form>
      </SgPanel>

      <SgPanel
        title="Pending Break-Glass Reviews (Safeguarding Lead / Auditor Queue)"
        subtitle="Only a different Safeguarding Lead may complete a review. Completing a review immediately terminates the break-glass window."
      >
        {loading ? (
          <SgEmptyState message="Loading pending break-glass reviews…" />
        ) : !caps.canReviewBreakGlass ? (
          <SgEmptyState message="Pending break-glass reviews are visible only to staff holding safeguarding_lead or safeguarding_auditor duties." />
        ) : pending.length === 0 ? (
          <SgEmptyState message="No unreviewed break-glass sessions pending in your campus scope." />
        ) : (
          <div className="sg-table-wrap">
            <table className="sg-table">
              <thead>
                <tr>
                  <th>Case</th>
                  <th>Requester</th>
                  <th>Justification</th>
                  <th>Expires</th>
                  <th>Lead Review</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((b) => (
                  <tr key={b.id}>
                    <td className="sg-mono">
                      <Link href={`/admin/safeguarding/cases/${b.case_id}`} style={{ color: "#0a2142", fontWeight: 700 }}>
                        {shortId(b.case_id)}
                      </Link>
                    </td>
                    <td className="sg-mono">{shortId(b.user_id)}</td>
                    <td style={{ maxWidth: "320px" }}>{b.reason}</td>
                    <td className="sg-tabular">{formatDateTime(b.expires_at)}</td>
                    <td>
                      {caps.canLeadSafeguarding ? (
                        <div className="sg-row-actions">
                          <input
                            className="sg-input"
                            style={{ width: "200px" }}
                            placeholder="Review note (min 5 chars)"
                            value={reviewNotes[b.id] || ""}
                            onChange={(e) =>
                              setReviewNotes((prev) => ({ ...prev, [b.id]: e.target.value }))
                            }
                          />
                          <button
                            type="button"
                            className="sg-btn sg-btn-primary sg-btn-sm"
                            disabled={busy || (reviewNotes[b.id] || "").trim().length < 5}
                            onClick={() => void handleReview(b.id)}
                          >
                            Complete Review &amp; End
                          </button>
                        </div>
                      ) : (
                        <span style={{ fontSize: "0.78rem", color: "#64748b" }}>Auditor read-only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SgPanel>
    </div>
  );
}
