"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  deriveM34Capabilities,
  formatDateTime,
  formatLabel,
  isTeacherSummaryProfile,
  m34SupportApi,
  M34ApiError,
  type MyDuty,
  type SupportProfileView,
  type SupportReferral,
  type SupportReport,
  type SupportTask,
} from "./_lib/api";
import {
  DutyChipBar,
  EmptyState,
  ErrorBanner,
  GlassCard,
  KpiTile,
  StatusBadge,
  SupportBoundaryBanner,
  SupportHero,
} from "./_components/SupportUI";

export default function StudentSupportDashboardPage() {
  const [duties, setDuties] = useState<MyDuty[]>([]);
  const [profiles, setProfiles] = useState<SupportProfileView[]>([]);
  const [referrals, setReferrals] = useState<SupportReferral[]>([]);
  const [tasks, setTasks] = useState<SupportTask[]>([]);
  const [report, setReport] = useState<SupportReport | null>(null);
  const [campusFilter, setCampusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const myDuties = await m34SupportApi.myDuties();
      setDuties(myDuties);
      const caps = deriveM34Capabilities(myDuties);

      const [profRes, refRes, taskRes, repRes] = await Promise.allSettled([
        m34SupportApi.listProfiles({
          status: "active",
          campus_id: campusFilter.trim() || undefined,
          limit: 25,
        }),
        m34SupportApi.listReferrals({ limit: 25 }),
        m34SupportApi.listTasks(),
        caps.canViewSupportReports
          ? m34SupportApi.report(campusFilter.trim() || undefined)
          : Promise.resolve(null),
      ]);

      setProfiles(profRes.status === "fulfilled" ? profRes.value : []);
      setReferrals(refRes.status === "fulfilled" ? refRes.value : []);
      setTasks(taskRes.status === "fulfilled" ? taskRes.value : []);
      setReport(repRes.status === "fulfilled" ? repRes.value : null);
    } catch (e) {
      setError(e instanceof M34ApiError ? e.message : "Unable to load student support overview.");
    } finally {
      setLoading(false);
    }
  }, [campusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const [dateWindow] = useState(() => ({
    todayIso: new Date().toISOString().slice(0, 10),
    thirtyDaysIso: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
  }));

  const caps = deriveM34Capabilities(duties);
  const pendingReferrals = referrals.filter((r) => r.status === "submitted");
  const todayIso = dateWindow.todayIso;
  const upcomingReviews = profiles.filter((p) => {
    if (isTeacherSummaryProfile(p) || !p.review_due) return false;
    return p.review_due <= dateWindow.thirtyDaysIso;
  });

  const totalApprovedAccommodations = report
    ? Object.values(report.accommodations_by_kind).reduce<string | number>(
        (acc, v) => {
          if (acc === "<5" || v === "<5") return "Suppressed (<5 groups)";
          return Number(acc) + Number(v);
        },
        0,
      )
    : "—";

  return (
    <div className="sup-stack">
      <SupportHero
        title="Student Support Dashboard"
        subtitle="Operational overview of active student support profiles, versioned support plans, referrals, accommodations, and upcoming review milestones within your authorised campus scope."
        actions={
          <>
            <Link href="/admin/student-support/profiles" className="sup-btn sup-btn-gold">
              Open Support Profiles
            </Link>
            <Link href="/admin/student-support/referrals" className="sup-btn sup-btn-outline">
              Referrals & Tasks
            </Link>
          </>
        }
      />

      <DutyChipBar duties={duties} />
      <SupportBoundaryBanner showExamNotice />
      <ErrorBanner message={error} />

      <GlassCard
        title="Campus-Scoped Operational KPIs"
        subtitle="Aggregate counts from /api/v1/student-support/reports preserve <5 small-group suppression."
        actions={
          <div className="sup-row-actions">
            <input
              type="text"
              className="sup-input"
              style={{ width: "220px" }}
              placeholder="Filter by Campus UUID (optional)"
              value={campusFilter}
              onChange={(e) => setCampusFilter(e.target.value)}
            />
            <button type="button" className="sup-btn sup-btn-outline sup-btn-sm" onClick={() => void load()}>
              Refresh
            </button>
          </div>
        }
      >
        <div className="sup-kpi-grid">
          <KpiTile
            label="Active Support Profiles"
            value={report ? report.active_profiles : profiles.length}
            note={report ? "Aggregate report" : "Visible in your team"}
          />
          <KpiTile
            label="Approved Support Plans"
            value={report ? report.active_plans : "—"}
            note="Current approved versions"
          />
          <KpiTile
            label="Pending Referrals"
            value={report?.referrals_by_status?.submitted ?? pendingReferrals.length}
            note="Awaiting triage/decision"
          />
          <KpiTile
            label="Plan Reviews Due"
            value={report ? report.reviews_due : upcomingReviews.length}
            note={`On or before ${todayIso}`}
          />
          <KpiTile
            label="Open Follow-Up Tasks"
            value={tasks.length}
            note={report ? `Overdue: ${String(report.overdue_tasks)}` : "Assigned to or created by you"}
          />
          <KpiTile
            label="Approved Accommodations"
            value={totalApprovedAccommodations}
            note="Record-only; no M5/M9/M10 sync"
          />
        </div>
      </GlassCard>

      <div className="sup-grid-2">
        <GlassCard
          title="Authorised Support Profiles"
          subtitle="Click a profile to manage plans, accommodations, meetings, consents, and M25 documents."
          actions={
            <Link href="/admin/student-support/profiles" className="sup-btn sup-btn-outline sup-btn-sm">
              View All ({profiles.length})
            </Link>
          }
        >
          {loading ? (
            <EmptyState message="Loading authorised profiles…" />
          ) : profiles.length === 0 ? (
            <EmptyState message="No support profiles are visible in your current duty or team scope." />
          ) : (
            <div className="sup-table-wrap">
              <table className="sup-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Status</th>
                    <th>View Scope</th>
                    <th>Review Due</th>
                  </tr>
                </thead>
                <tbody>
                  {profiles.slice(0, 8).map((p) => {
                    const isTeacher = isTeacherSummaryProfile(p);
                    return (
                      <tr key={p.id}>
                        <td>
                          <Link
                            href={`/admin/student-support/profiles/${p.id}`}
                            style={{ fontWeight: 600, color: "#10243D", textDecoration: "none" }}
                          >
                            {p.student_name || `Student ${p.student_id.slice(0, 8)}`}
                          </Link>
                          <div style={{ fontSize: "0.75rem", color: "#52627a" }}>
                            {p.class_label || "Class unassigned"}
                          </div>
                        </td>
                        <td>
                          <StatusBadge status={p.status} />
                        </td>
                        <td>
                          <span className={`sup-badge ${isTeacher ? "sup-badge-gold" : "sup-badge-navy"}`}>
                            {isTeacher ? "Teacher Classroom View" : "Full Support Team"}
                          </span>
                        </td>
                        <td className="sup-tabular">
                          {isTeacher ? "—" : p.review_due || "Not set"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>

        <GlassCard
          title="Pending & Active Referrals"
          subtitle={
            caps.canAssignReferrals
              ? "Coordinator inbox: assign and decide incoming referrals (never your own)."
              : "Referrals you submitted or were assigned to."
          }
          actions={
            <Link href="/admin/student-support/referrals" className="sup-btn sup-btn-outline sup-btn-sm">
              Manage Referrals
            </Link>
          }
        >
          {loading ? (
            <EmptyState message="Loading referrals…" />
          ) : referrals.length === 0 ? (
            <EmptyState message="No referrals currently visible in your scope." />
          ) : (
            <div className="sup-table-wrap">
              <table className="sup-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Target Role</th>
                    <th>Urgency</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {referrals.slice(0, 8).map((r) => (
                    <tr key={r.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {r.student_name || `Student ${r.student_id.slice(0, 8)}`}
                        </div>
                        <div style={{ fontSize: "0.75rem", color: "#52627a" }}>{r.reason.slice(0, 70)}</div>
                      </td>
                      <td>{formatLabel(r.to_role)}</td>
                      <td>
                        <StatusBadge status={r.urgency} />
                      </td>
                      <td>
                        <StatusBadge status={r.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      </div>

      <GlassCard
        title="Your Open Support Tasks"
        subtitle="Tasks linked to active referrals or approved support plans."
        actions={
          <Link href="/admin/student-support/referrals" className="sup-btn sup-btn-outline sup-btn-sm">
            Create or Update Tasks
          </Link>
        }
      >
        {tasks.length === 0 ? (
          <EmptyState message="No open support tasks assigned to or created by you." />
        ) : (
          <div className="sup-table-wrap">
            <table className="sup-table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Linked To</th>
                  <th>Due Date</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((t) => (
                  <tr key={t.id}>
                    <td style={{ fontWeight: 600 }}>{t.title}</td>
                    <td>{t.plan_id ? `Plan ${t.plan_id.slice(0, 8)}` : t.referral_id ? `Referral ${t.referral_id.slice(0, 8)}` : "—"}</td>
                    <td className="sup-tabular">{t.due_on || "No due date"}</td>
                    <td className="sup-tabular">{formatDateTime(t.created_at)}</td>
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
