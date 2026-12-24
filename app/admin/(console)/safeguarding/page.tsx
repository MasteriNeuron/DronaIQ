"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CASE_STATUSES,
  formatDateTime,
  formatLabel,
  m34SafeguardingApi,
  m34SupportApi,
  M34ApiError,
  shortId,
  URGENCY_LEVELS,
  type CaseStatus,
  type MyDuty,
  type SafeguardingCaseSummary,
  type UrgencyLevel,
} from "../student-support/_lib/api";
import {
  AccessLevelBadge,
  CaseStatusBadge,
  SgDutyStrip,
  SgEmptyState,
  SgErrorBanner,
  SgPanel,
  UrgencyBadge,
} from "./_components/SafeguardingUI";

export default function SafeguardingCaseQueuePage() {
  const [duties, setDuties] = useState<MyDuty[]>([]);
  const [cases, setCases] = useState<SafeguardingCaseSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState<CaseStatus | "">("");
  const [urgencyFilter, setUrgencyFilter] = useState<UrgencyLevel | "">("");
  const [campusFilter, setCampusFilter] = useState("");
  const [directCaseId, setDirectCaseId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [me, list] = await Promise.all([
        m34SupportApi.myDuties(),
        m34SafeguardingApi.listCases({
          status: statusFilter || undefined,
          urgency: urgencyFilter || undefined,
          campus_id: campusFilter.trim() || undefined,
          limit: 100,
        }),
      ]);
      setDuties(me);
      setCases(list);
    } catch (e) {
      setCases([]);
      setError(
        e instanceof M34ApiError && e.status === 403
          ? "Not permitted. Safeguarding access requires an explicit safeguarding duty or an active single-case break-glass grant."
          : e instanceof M34ApiError
            ? e.message
            : "Unable to load restricted safeguarding queue.",
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, urgencyFilter, campusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const unackUrgentCount = cases.filter(
    (c) => c.status !== "closed" && c.urgency !== "routine" && !c.acknowledged,
  ).length;

  return (
    <div className="sg-stack">
      <SgDutyStrip duties={duties} />
      <SgErrorBanner message={error} />

      <div className="sg-banner sg-banner-neutral">
        <strong>Queue Confidentiality Rules:</strong> Case lists intentionally omit narratives, student names, and reporter identities. Every list read is logged in <code className="sg-mono">sg_audit</code>. Persons named in a concern and reporters are automatically excluded from every access path.
      </div>

      {unackUrgentCount > 0 ? (
        <div role="alert" className="sg-banner sg-banner-error">
          <strong>Action Required:</strong> {unackUrgentCount} urgent or immediate safeguarding case(s) have not yet been acknowledged by you. Open each case and record acknowledgement — queued M18 notifications are not receipt.
        </div>
      ) : null}

      <SgPanel
        title="Restricted Safeguarding Case Queue"
        subtitle="Showing only cases authorised by your campus safeguarding duty, explicit case access grant, or active break-glass session."
        actions={
          <div className="sg-row-actions">
            <select
              className="sg-select"
              style={{ width: "145px" }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as CaseStatus | "")}
            >
              <option value="">All Statuses</option>
              {CASE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {formatLabel(s)}
                </option>
              ))}
            </select>
            <select
              className="sg-select"
              style={{ width: "145px" }}
              value={urgencyFilter}
              onChange={(e) => setUrgencyFilter(e.target.value as UrgencyLevel | "")}
            >
              <option value="">All Urgencies</option>
              {URGENCY_LEVELS.map((u) => (
                <option key={u} value={u}>
                  {formatLabel(u)}
                </option>
              ))}
            </select>
            <input
              className="sg-input"
              style={{ width: "180px" }}
              placeholder="Campus UUID"
              value={campusFilter}
              onChange={(e) => setCampusFilter(e.target.value)}
            />
            <button type="button" className="sg-btn sg-btn-outline sg-btn-sm" onClick={() => void load()}>
              Refresh
            </button>
          </div>
        }
      >
        {loading ? (
          <SgEmptyState message="Loading authorised cases…" />
        ) : cases.length === 0 ? (
          <SgEmptyState message="No safeguarding cases are visible in your authorised scope." />
        ) : (
          <div className="sg-table-wrap">
            <table className="sg-table">
              <thead>
                <tr>
                  <th>Case No</th>
                  <th>Urgency</th>
                  <th>Status</th>
                  <th>Your Access</th>
                  <th>Ack</th>
                  <th>Lead</th>
                  <th>Review Date</th>
                  <th>Updated</th>
                  <th>Open</th>
                </tr>
              </thead>
              <tbody>
                {cases.map((c) => {
                  const highlight = c.status !== "closed" && c.urgency !== "routine" && !c.acknowledged;
                  return (
                    <tr key={c.id} className={highlight ? "sg-row-urgent" : undefined}>
                      <td className="sg-mono" style={{ fontWeight: 700 }}>
                        {c.case_no}
                        <div style={{ fontSize: "0.7rem", color: "#64748b", fontWeight: 400 }}>
                          Reporter: {formatLabel(c.reporter_kind)}
                        </div>
                      </td>
                      <td>
                        <UrgencyBadge urgency={c.urgency} />
                      </td>
                      <td>
                        <CaseStatusBadge status={c.status} />
                      </td>
                      <td>
                        <AccessLevelBadge level={c.your_access} />
                      </td>
                      <td>
                        {c.acknowledged ? (
                          <span className="sg-badge sg-badge-green">Acknowledged</span>
                        ) : (
                          <span className="sg-badge sg-badge-urgent">Unacknowledged</span>
                        )}
                      </td>
                      <td className="sg-mono">{shortId(c.lead_user_id)}</td>
                      <td className="sg-tabular">{c.review_date || "—"}</td>
                      <td className="sg-tabular">{formatDateTime(c.updated_at)}</td>
                      <td>
                        <Link
                          href={`/admin/safeguarding/cases/${c.id}`}
                          className="sg-btn sg-btn-primary sg-btn-sm"
                        >
                          Open Case
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SgPanel>

      <SgPanel
        title="Direct Case Open (Including Active Break-Glass)"
        subtitle="If you hold an active single-case break-glass session or direct case link, enter the Case UUID below. A refused or missing case returns the same plain 403."
      >
        <div className="sg-row-actions">
          <input
            className="sg-input"
            style={{ maxWidth: "360px" }}
            placeholder="Case UUID"
            value={directCaseId}
            onChange={(e) => setDirectCaseId(e.target.value)}
          />
          {directCaseId.trim() ? (
            <Link
              href={`/admin/safeguarding/cases/${encodeURIComponent(directCaseId.trim())}`}
              className="sg-btn sg-btn-gold sg-btn-sm"
            >
              Open Case Record
            </Link>
          ) : (
            <button type="button" className="sg-btn sg-btn-outline sg-btn-sm" disabled>
              Open Case Record
            </button>
          )}
        </div>
      </SgPanel>
    </div>
  );
}
