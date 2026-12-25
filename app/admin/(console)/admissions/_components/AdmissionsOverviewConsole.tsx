"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  Building2,
  CheckCircle2,
  FileText,
  Inbox,
  IndianRupee,
  RefreshCw,
  TrendingUp,
  Users,
} from "lucide-react";
import type { AdmissionsDirectory } from "../_lib/directory";
import {
  AdmissionsApiError,
  admFetch,
  formatPaise,
  humanize,
  labelOf,
  type DashboardData,
} from "../_lib/api";
import {
  AdmAlert,
  AdmCard,
  AdmEmpty,
  AdmSkeleton,
  AdmStat,
  AdmTable,
  AdmTd,
  StatusPill,
  m2BtnGhost,
  m2Input,
} from "./AdmissionsUI";

export function AdmissionsOverviewConsole({ directory }: { directory: AdmissionsDirectory }) {
  const defaultSession = directory.sessions.find((s) => s.is_current)?.id ?? directory.sessions[0]?.id ?? "";
  const [sessionId, setSessionId] = useState(defaultSession);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async (sid: string) => {
    setLoading(true);
    setError(null);
    try {
      const url = sid
        ? `/api/v1/admissions-crm/dashboard?session=${encodeURIComponent(sid)}`
        : "/api/v1/admissions-crm/dashboard";
      const res = await admFetch<DashboardData>(url);
      setData(res);
    } catch (e) {
      setError(e instanceof AdmissionsApiError ? e.message : "Could not load admissions dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadDashboard(sessionId);
    });
    return () => {
      active = false;
    };
  }, [sessionId, loadDashboard]);

  const totalLeads = data?.conversion.leads ?? 0;
  const totalApplied = data?.conversion.applied ?? 0;
  const totalEnrolled = data?.conversion.enrolled ?? 0;
  const conversionPct = totalLeads > 0 ? Math.round((totalEnrolled / totalLeads) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter dashboard by academic session"
            value={sessionId}
            onChange={(e) => setSessionId(e.target.value)}
            className={`${m2Input} w-56 py-2`}
          >
            <option value="">All academic sessions</option>
            {directory.sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} {s.is_current ? "(Current)" : ""}
              </option>
            ))}
          </select>
        </div>
        <button type="button" onClick={() => void loadDashboard(sessionId)} className={m2BtnGhost} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh metrics
        </button>
      </div>

      {error ? <AdmAlert tone="error">{error}</AdmAlert> : null}

      {loading ? (
        <AdmSkeleton rows={5} />
      ) : data ? (
        <>
          {/* Top KPI Row */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <AdmStat
              label="Enquiries & Conversion"
              value={totalLeads}
              hint={`${totalApplied} applied · ${totalEnrolled} enrolled (${conversionPct}%)`}
              icon={<TrendingUp className="h-4 w-4" />}
              tone="gold"
            />
            <AdmStat
              label="Overdue Follow-ups"
              value={data.overdue_followups}
              hint={`${data.pending_duplicates} duplicate leads to review`}
              icon={<AlertTriangle className="h-4 w-4" />}
              tone={data.overdue_followups > 0 ? "warn" : "ok"}
            />
            <AdmStat
              label="Pending Approvals"
              value={data.pending_approvals}
              hint="Maker-checker queue (admission, waivers, overrides)"
              icon={<CheckCircle2 className="h-4 w-4" />}
              tone={data.pending_approvals > 0 ? "warn" : "default"}
            />
            <AdmStat
              label="Application Fees"
              value={formatPaise(data.fees.collected_paise)}
              hint={`${formatPaise(data.fees.pending_paise)} pending`}
              icon={<IndianRupee className="h-4 w-4" />}
              tone="ok"
            />
          </div>

          {/* Quick Jump Workspaces */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { href: "/admin/admissions/leads", title: "Enquiry inbox", desc: "Leads, assignments, follow-ups & calls", icon: Inbox },
              { href: "/admin/admissions/applications", title: "Applications & docs", desc: "Review forms, verify docs & issue links", icon: FileText },
              { href: "/admin/admissions/assessments", title: "Assessments & merit", desc: "Tests, interviews, scorecards & ranking", icon: Award },
              { href: "/admin/admissions/seats", title: "Seats & onboarding", desc: "Class seat matrix, offers & SIS handoff", icon: Building2 },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="m2-kpi group flex items-start justify-between gap-3 rounded-2xl p-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold text-adm-navy">
                      <Icon className="h-4 w-4 text-adm-gold" />
                      <span>{item.title}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{item.desc}</p>
                  </div>
                  <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-adm-navy" />
                </Link>
              );
            })}
          </div>

          {/* Pipeline & Application Status */}
          <div className="grid gap-6 lg:grid-cols-2">
            <AdmCard
              title="Enquiry pipeline by stage"
              subtitle="Active non-merged leads across CRM stages"
              icon={<BarChart3 className="h-4 w-4" />}
            >
              {Object.keys(data.leads_by_stage).length === 0 ? (
                <AdmEmpty title="No leads recorded yet" />
              ) : (
                <div className="space-y-3">
                  {Object.entries(data.leads_by_stage).map(([stage, count]) => {
                    const pct = totalLeads > 0 ? Math.min(100, Math.round((count / totalLeads) * 100)) : 0;
                    return (
                      <div key={stage}>
                        <div className="mb-1 flex items-center justify-between text-xs">
                          <span className="font-medium capitalize text-slate-700">{humanize(stage)}</span>
                          <span className="font-semibold tabular-nums text-adm-navy">
                            {count} ({pct}%)
                          </span>
                        </div>
                        <progress
                          className="h-2 w-full overflow-hidden rounded-full accent-slate-900"
                          value={Math.max(pct, 4)}
                          max={100}
                          aria-label={`${humanize(stage)} ${pct}%`}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </AdmCard>

            <AdmCard
              title="Applications by status"
              subtitle="Current distribution from draft through enrolled"
              icon={<FileText className="h-4 w-4" />}
            >
              {Object.keys(data.applications_by_status).length === 0 ? (
                <AdmEmpty title="No applications started yet" />
              ) : (
                <div className="flex flex-wrap gap-2">
                  {Object.entries(data.applications_by_status).map(([st, count]) => (
                    <div
                      key={st}
                      className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5"
                    >
                      <span className="text-xs font-medium capitalize text-slate-600">{humanize(st)}</span>
                      <span className="rounded-full bg-adm-navy px-2 py-0.5 text-xs font-semibold tabular-nums text-white">
                        {count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </AdmCard>
          </div>

          {/* Campaign & Enquiry Source Analytics */}
          <AdmCard
            title="Campaign & enquiry source analytics"
            subtitle="Lead volume, application conversion, and enrolments by acquisition channel"
            icon={<TrendingUp className="h-4 w-4" />}
          >
            {data.leads_by_source.length === 0 ? (
              <AdmEmpty title="No source analytics available yet" />
            ) : (
              <AdmTable head={["Source", "Leads", "Applications", "Enrolled", "Lead → Enrolled"]}>
                {data.leads_by_source.map((row) => {
                  const pct = row.leads > 0 ? Math.round((row.enrolled / row.leads) * 100) : 0;
                  return (
                    <tr key={row.source} className="hover:bg-slate-50/70">
                      <AdmTd className="font-medium text-adm-navy">{row.source}</AdmTd>
                      <AdmTd className="tabular-nums text-slate-700">{row.leads}</AdmTd>
                      <AdmTd className="tabular-nums text-slate-700">{row.applications}</AdmTd>
                      <AdmTd className="tabular-nums font-semibold text-emerald-700">{row.enrolled}</AdmTd>
                      <AdmTd>
                        <StatusPill tone={pct >= 20 ? "ok" : pct > 0 ? "gold" : "neutral"}>{pct}%</StatusPill>
                      </AdmTd>
                    </tr>
                  );
                })}
              </AdmTable>
            )}
          </AdmCard>

          {/* Class-Wise Seats & Counsellor / Handoff Summary */}
          <div className="grid gap-6 lg:grid-cols-2">
            <AdmCard
              title="Class-wise seat availability"
              subtitle="Live capacity, held seats (offered/accepted/enrolled), and waitlisted applicants"
              icon={<Building2 className="h-4 w-4" />}
            >
              {data.seats.length === 0 ? (
                <AdmEmpty
                  title="No seat matrix configured"
                  description="Configure class-wise capacity under Seats, Offers & Onboarding."
                />
              ) : (
                <AdmTable head={["Class", "Category", "Occupancy", "Waiting"]}>
                  {data.seats.map((s, idx) => {
                    const avail = Math.max(0, s.seats - s.held);
                    return (
                      <tr key={`${s.class_id}-${s.category}-${idx}`} className="hover:bg-slate-50/70">
                        <AdmTd className="font-medium text-adm-navy">{labelOf(directory.classLabels, s.class_id)}</AdmTd>
                        <AdmTd className="capitalize text-xs text-slate-600">{humanize(s.category)}</AdmTd>
                        <AdmTd>
                          <div className="text-xs font-semibold tabular-nums text-adm-navy">
                            {s.held} / {s.seats} ({avail} open)
                          </div>
                        </AdmTd>
                        <AdmTd>
                          <StatusPill tone={s.waiting > 0 ? "warn" : "neutral"}>{s.waiting}</StatusPill>
                        </AdmTd>
                      </tr>
                    );
                  })}
                </AdmTable>
              )}
            </AdmCard>

            <AdmCard
              title="Counsellor workload & SIS handoffs"
              subtitle="Open lead distribution and student onboarding queue status"
              icon={<Users className="h-4 w-4" />}
            >
              <div className="space-y-4">
                <div>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Active counsellor load
                  </div>
                  {data.counsellor_load.length === 0 ? (
                    <p className="text-xs text-slate-500">No assigned open leads right now.</p>
                  ) : (
                    <div className="space-y-2">
                      {data.counsellor_load.map((c) => (
                        <div
                          key={c.user_id}
                          className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2 text-xs"
                        >
                          <span className="font-medium capitalize text-adm-navy">
                            {labelOf(directory.staffLabels, c.user_id)}
                          </span>
                          <StatusPill tone="gold">{c.open_leads} open</StatusPill>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Student onboarding handoffs (Module 3 queue)
                  </div>
                  {Object.keys(data.handoffs).length === 0 ? (
                    <p className="text-xs text-slate-500">No student handoffs queued yet.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {Object.entries(data.handoffs).map(([st, count]) => (
                        <StatusPill key={st} tone={st === "completed" ? "ok" : st === "dead" ? "bad" : "warn"}>
                          {humanize(st)}: {count}
                        </StatusPill>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </AdmCard>
          </div>
        </>
      ) : null}
    </div>
  );
}
