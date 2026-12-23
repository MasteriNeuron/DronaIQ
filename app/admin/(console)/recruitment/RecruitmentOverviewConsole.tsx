"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  computeConversionRate,
  computeVacancyFillRate,
  formatInrFromPaise,
  PIPELINE_STAGES,
  recApi,
  STAGE_LABELS,
  type ApplicationRecord,
  type ExternalAdapterRecord,
  type HandoffRecord,
  type InterviewRecord,
  type OfferRecord,
  type RequisitionRecord,
} from "./_lib/api";
import type { RecruitmentDirectory } from "./_lib/directory";
import { EmptyState, InlineBanner, KpiTile, RecCard, StatusBadge } from "./_components/RecUI";

function unwrapList<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  if (res && typeof res === "object") {
    const obj = res as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as T[];
  }
  return [];
}

function adapterTone(status: string): "emerald" | "amber" | "rose" | "slate" {
  if (status === "available") return "emerald";
  if (status === "disabled") return "rose";
  return "amber";
}

export function RecruitmentOverviewConsole({ directory }: { directory: RecruitmentDirectory }) {
  const [requisitions, setRequisitions] = useState<RequisitionRecord[]>([]);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [interviews, setInterviews] = useState<InterviewRecord[]>([]);
  const [offers, setOffers] = useState<OfferRecord[]>([]);
  const [handoffs, setHandoffs] = useState<HandoffRecord[]>([]);
  const [adapters, setAdapters] = useState<ExternalAdapterRecord[]>([]);
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);

  const [deptFilter, setDeptFilter] = useState("all");
  const [campusFilter, setCampusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      recApi.list<RequisitionRecord>("requisitions").catch(() => ({ items: [] })),
      recApi.listApplications({ limit: 200 }).catch(() => []),
      recApi.list<InterviewRecord>("interviews").catch(() => ({ items: [] })),
      recApi.list<OfferRecord>("offers").catch(() => ({ items: [] })),
      recApi.listHandoffs().catch(() => []),
      recApi.list<ExternalAdapterRecord>("adapters").catch(() => ({ items: [] })),
      recApi.getSummaryReport().catch(() => null),
    ])
      .then(([reqRes, appRes, intRes, offRes, hoRes, adRes, sumRes]) => {
        if (!active) return;
        setRequisitions(unwrapList<RequisitionRecord>(reqRes));
        setApplications(unwrapList<ApplicationRecord>(appRes));
        setInterviews(unwrapList<InterviewRecord>(intRes));
        setOffers(unwrapList<OfferRecord>(offRes));
        setHandoffs(unwrapList<HandoffRecord>(hoRes));
        setAdapters(unwrapList<ExternalAdapterRecord>(adRes));
        setSummary(sumRes);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load recruitment overview");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const r of requisitions) if (r.department) set.add(r.department);
    return Array.from(set).sort();
  }, [requisitions]);

  const campuses = useMemo(() => {
    const set = new Set<string>();
    for (const r of requisitions) if (r.campus_ref) set.add(r.campus_ref);
    return Array.from(set).sort();
  }, [requisitions]);

  const filteredRequisitions = useMemo(() => {
    return requisitions.filter((r) => {
      if (deptFilter !== "all" && r.department !== deptFilter) return false;
      if (campusFilter !== "all" && (r.campus_ref ?? "") !== campusFilter) return false;
      return true;
    });
  }, [requisitions, deptFilter, campusFilter]);

  const metrics = useMemo(() => {
    const openVacancies = filteredRequisitions
      .filter((r) => r.status === "approved" || r.status === "open")
      .reduce((sum, r) => sum + Math.max(0, r.headcount - (r.filled_count ?? 0)), 0);
    const totalHeadcount = filteredRequisitions.reduce((sum, r) => sum + r.headcount, 0);
    const totalFilled = filteredRequisitions.reduce((sum, r) => sum + (r.filled_count ?? 0), 0);
    const fillRate = computeVacancyFillRate(totalFilled, totalHeadcount);

    const pendingApprovals =
      requisitions.filter((r) => r.status === "pending_approval").length +
      offers.filter((o) => o.status === "pending_approval").length +
      handoffs.filter((h) => h.status === "pending_approval").length;

    const scheduledInterviews = interviews.filter(
      (i) => i.status === "scheduled" || i.status === "in_progress",
    ).length;

    const hiredCount = applications.filter((a) => a.stage === "hired").length;
    const hireRate = computeConversionRate(hiredCount, applications.length);

    let totalCostPaise = 0;
    if (summary && Array.isArray(summary.hiring_cost)) {
      for (const row of summary.hiring_cost as Array<Record<string, unknown>>) {
        totalCostPaise += Number(row.total_paise ?? row.amount_paise ?? 0);
      }
    }

    return {
      openVacancies,
      fillRate,
      pendingApprovals,
      scheduledInterviews,
      hireRate,
      totalCostPaise,
    };
  }, [filteredRequisitions, requisitions, offers, handoffs, interviews, applications, summary]);

  const stageCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of applications) {
      counts.set(a.stage, (counts.get(a.stage) ?? 0) + 1);
    }
    return PIPELINE_STAGES.map((stage) => ({
      stage,
      label: STAGE_LABELS[stage],
      count: counts.get(stage) ?? 0,
    }));
  }, [applications]);

  const maxStageCount = Math.max(1, ...stageCounts.map((s) => s.count));

  return (
    <div className="space-y-5">
      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <KpiTile
          label="Open Vacancies"
          value={metrics.openVacancies}
          hint={`${metrics.fillRate}% overall fill rate`}
          tone="navy"
        />
        <KpiTile
          label="Active Pipeline"
          value={applications.length}
          hint={`${metrics.hireRate}% hire conversion`}
          tone="gold"
        />
        <KpiTile
          label="Pending Approvals"
          value={metrics.pendingApprovals}
          hint="Requisitions, offers, handoffs"
          tone="amber"
        />
        <KpiTile
          label="Upcoming Interviews"
          value={metrics.scheduledInterviews}
          hint="Scheduled / in progress"
          tone="emerald"
        />
        <KpiTile
          label="Tracked Hiring Cost"
          value={formatInrFromPaise(metrics.totalCostPaise)}
          hint="Verified recruitment spend"
          tone="navy"
        />
      </div>

      {/* Filters */}
      <RecCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="rec-select w-auto"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              aria-label="Filter by department"
            >
              <option value="all">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              className="rec-select w-auto"
              value={campusFilter}
              onChange={(e) => setCampusFilter(e.target.value)}
              aria-label="Filter by campus"
            >
              <option value="all">All Campuses</option>
              {campuses.map((c) => (
                <option key={c} value={c}>
                  Campus {c.slice(0, 8)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            {directory.canManage ? (
              <Link href="/admin/recruitment/vacancies" className="rec-btn-gold">
                + New Requisition / Posting
              </Link>
            ) : null}
            <Link href="/admin/recruitment/candidates" className="rec-btn-primary">
              Open Kanban Pipeline
            </Link>
          </div>
        </div>
      </RecCard>

      {/* Funnel & Open Requisitions */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <RecCard className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#0f1e3c]">Candidate Pipeline Funnel</h2>
              <p className="text-xs text-slate-500">Live stage distribution across all active postings</p>
            </div>
            <Link
              href="/admin/recruitment/reports"
              className="text-xs font-semibold text-[#9c7216] hover:underline"
            >
              Full Analytics →
            </Link>
          </div>
          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">Loading pipeline funnel...</p>
          ) : (
            <div className="space-y-2.5">
              {stageCounts.map((item) => {
                const widthPct = Math.max(4, Math.round((item.count / maxStageCount) * 100));
                return (
                  <div key={item.stage} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700">{item.label}</span>
                      <span className="font-bold text-[#0f1e3c]">{item.count}</span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#0f1e3c] to-[#c8a24a] transition-all"
                        style={{ width: `${item.count === 0 ? 0 : widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </RecCard>

        <RecCard className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#0f1e3c]">Active Requisitions &amp; Vacancies</h2>
              <p className="text-xs text-slate-500">Filtered by department and campus</p>
            </div>
            <Link
              href="/admin/recruitment/vacancies"
              className="text-xs font-semibold text-[#9c7216] hover:underline"
            >
              Manage All →
            </Link>
          </div>
          {filteredRequisitions.length === 0 ? (
            <EmptyState
              title="No requisitions yet"
              description="Create a workforce plan and vacancy requisition to start hiring."
            />
          ) : (
            <div className="space-y-2.5">
              {filteredRequisitions.slice(0, 6).map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between rounded-xl border border-slate-100 bg-white/80 px-3.5 py-2.5 text-sm"
                >
                  <div>
                    <p className="font-bold text-[#0f1e3c]">
                      {req.designation}{" "}
                      <span className="font-normal text-slate-500">· {req.department}</span>
                    </p>
                    <p className="text-xs text-slate-500">
                      {req.filled_count ?? 0}/{req.headcount} filled · {req.employment_type.replace("_", " ")}
                    </p>
                  </div>
                  <StatusBadge
                    tone={
                      req.status === "approved"
                        ? "emerald"
                        : req.status === "pending_approval"
                          ? "amber"
                          : "slate"
                    }
                  >
                    {req.status.replace("_", " ")}
                  </StatusBadge>
                </div>
              ))}
            </div>
          )}
        </RecCard>
      </div>

      {/* External Integration Adapters Strip */}
      <RecCard className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#0f1e3c]">
              Connected Module Adapters (M13 / M18 / M25 / M27 / M28)
            </h2>
            <p className="text-xs text-slate-500">
              Fail-safe contract status from <code className="font-mono">rec_external_adapters</code>
            </p>
          </div>
          <Link
            href="/admin/recruitment/reports"
            className="text-xs font-semibold text-[#9c7216] hover:underline"
          >
            Configure Adapters →
          </Link>
        </div>
        {adapters.length === 0 ? (
          <p className="text-xs text-slate-500">
            Adapters default to <span className="font-semibold">unavailable</span> until enabled by Principal.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {adapters.map((ad) => (
              <div
                key={ad.adapter_key}
                className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
              >
                <span className="font-mono font-semibold text-[#0f1e3c]">{ad.adapter_key}</span>
                <StatusBadge tone={adapterTone(ad.status)}>{ad.status}</StatusBadge>
              </div>
            ))}
          </div>
        )}
      </RecCard>
    </div>
  );
}
