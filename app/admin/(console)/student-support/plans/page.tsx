"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  deriveM34Capabilities,
  isTeacherSummaryProfile,
  m34SupportApi,
  M34ApiError,
  PLAN_STATUSES,
  type MyDuty,
  type PlanStatus,
  type SupportPlanSummary,
  type SupportProfileFull,
} from "../_lib/api";
import {
  DutyChipBar,
  EmptyState,
  ErrorBanner,
  GlassCard,
  NoticeBanner,
  StatusBadge,
  SupportHero,
} from "../_components/SupportUI";

interface PlanWithStudent extends SupportPlanSummary {
  student_name: string;
}

export default function SupportPlansHubPage() {
  const [duties, setDuties] = useState<MyDuty[]>([]);
  const [rows, setRows] = useState<PlanWithStudent[]>([]);
  const [statusFilter, setStatusFilter] = useState<PlanStatus | "">("");
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myDuties, profs] = await Promise.all([
        m34SupportApi.myDuties(),
        m34SupportApi.listProfiles({ limit: 50 }),
      ]);
      setDuties(myDuties);
      const fullProfiles = profs.filter((p): p is SupportProfileFull => !isTeacherSummaryProfile(p));
      const planLists = await Promise.all(
        fullProfiles.map(async (p) => {
          try {
            const plans = await m34SupportApi.listPlans(p.id);
            return plans.map((pl) => ({
              ...pl,
              student_name: p.student_name || `Student ${p.student_id.slice(0, 8)}`,
            }));
          } catch {
            return [];
          }
        }),
      );
      setRows(planLists.flat().sort((a, b) => b.version_no - a.version_no));
    } catch (e) {
      setError(e instanceof M34ApiError ? e.message : "Failed to load individual support plans.");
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

  async function handleDecide(planId: string, approve: boolean) {
    const note = (decisionNotes[planId] || "").trim();
    if (!approve && note.length < 3) {
      setError("A note of at least 3 characters is required to return a plan to draft.");
      return;
    }
    setBusyId(planId);
    setError(null);
    setNotice(null);
    try {
      await m34SupportApi.decidePlan(planId, { approve, note: note || undefined });
      setNotice(approve ? "Support plan approved. Any prior approved version has been superseded." : "Plan returned to draft.");
      await load();
    } catch (e) {
      setError(
        e instanceof M34ApiError && e.status === 403
          ? "Not permitted. A coordinator cannot approve a plan they authored (separation of duties)."
          : e instanceof M34ApiError
            ? e.message
            : "Decision failed.",
      );
    } finally {
      setBusyId(null);
    }
  }

  const filtered = rows.filter((r) => !statusFilter || r.status === statusFilter);

  return (
    <div className="sup-stack">
      <SupportHero
        title="Individual Support Plans"
        subtitle="Versioned, immutable-once-approved support plans with maker-checker approval (coordinators cannot approve their own drafts). Open any student profile to edit drafts, create new versions, or log progress."
      />

      <DutyChipBar duties={duties} />
      <ErrorBanner message={error} />
      <NoticeBanner message={notice} />

      <GlassCard
        title="Plan Versions Across Authorised Profiles"
        subtitle="Approved, superseded, and archived plans are frozen in the database; revisions always create a new version."
        actions={
          <select
            className="sup-select"
            style={{ width: "180px" }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as PlanStatus | "")}
          >
            <option value="">All Plan States</option>
            {PLAN_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        }
      >
        {loading ? (
          <EmptyState message="Loading support plan versions…" />
        ) : filtered.length === 0 ? (
          <EmptyState message="No support plans found in your authorised scope." />
        ) : (
          <div className="sup-table-wrap">
            <table className="sup-table">
              <thead>
                <tr>
                  <th>Student &amp; Version</th>
                  <th>Status</th>
                  <th>Effective Window</th>
                  <th>Review Date</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((pl) => (
                  <tr key={pl.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{pl.student_name}</div>
                      <div style={{ fontSize: "0.76rem", color: "#52627a" }}>
                        Version v{pl.version_no} {pl.summary ? `· ${pl.summary.slice(0, 75)}` : ""}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={pl.status} />
                    </td>
                    <td className="sup-tabular">
                      {pl.effective_from} → {pl.effective_to || "Ongoing"}
                    </td>
                    <td className="sup-tabular">{pl.review_date || "—"}</td>
                    <td>
                      <div className="sup-stack" style={{ gap: "0.4rem" }}>
                        <Link
                          href={`/admin/student-support/profiles/${pl.profile_id}?tab=plans&planId=${pl.id}`}
                          className="sup-btn sup-btn-outline sup-btn-sm"
                        >
                          Open Plan v{pl.version_no}
                        </Link>
                        {pl.status === "pending_approval" && caps.canApprovePlansAndAccommodations ? (
                          <div className="sup-row-actions">
                            <input
                              type="text"
                              className="sup-input"
                              style={{ width: "160px" }}
                              placeholder="Decision note…"
                              value={decisionNotes[pl.id] || ""}
                              onChange={(e) =>
                                setDecisionNotes((prev) => ({ ...prev, [pl.id]: e.target.value }))
                              }
                            />
                            <button
                              type="button"
                              className="sup-btn sup-btn-primary sup-btn-sm"
                              disabled={busyId === pl.id}
                              onClick={() => void handleDecide(pl.id, true)}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="sup-btn sup-btn-danger sup-btn-sm"
                              disabled={busyId === pl.id}
                              onClick={() => void handleDecide(pl.id, false)}
                            >
                              Return
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
}
