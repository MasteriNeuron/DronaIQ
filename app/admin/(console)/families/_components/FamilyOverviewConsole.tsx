"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  Clock,
  FileCheck2,
  Link2,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  Wrench,
} from "lucide-react";
import {
  famFetch,
  formatDateTime,
  humanize,
  type FamilyInsightRun,
  type FamilyReport,
} from "../_lib/api";
import {
  FamilyAlert,
  FamilyCard,
  FamilyEmpty,
  FamilySkeleton,
  FamilyStat,
  FamilyTable,
  FamilyTd,
  StatusPill,
  m4BtnGhost,
  m4BtnGold,
  m4BtnPrimary,
  m4Input,
  type PillTone,
} from "./FamilyUI";

const SEV_TONE: Record<string, PillTone> = {
  high: "bad",
  attention: "warn",
  info: "neutral",
};

export function FamilyOverviewConsole({ role }: { role: string }) {
  const [windowDays, setWindowDays] = useState(30);
  const [insightWindow, setInsightWindow] = useState(7);
  const [report, setReport] = useState<FamilyReport | null>(null);
  const [insights, setInsights] = useState<FamilyInsightRun | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const loadAll = useCallback(async (wReport: number, wInsights: number) => {
    setLoading(true);
    setError(null);
    try {
      const [rep, ins] = await Promise.all([
        famFetch<FamilyReport>(`/api/v1/family/guardians/report?window_days=${wReport}`),
        famFetch<FamilyInsightRun>(`/api/v1/family/guardians/insights?window_days=${wInsights}`),
      ]);
      setReport(rep);
      setInsights(ins);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load family overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAll(windowDays, insightWindow);
    });
    return () => {
      active = false;
    };
  }, [windowDays, insightWindow, loadAll]);

  async function onPublishInsights() {
    setBusyAction("publish");
    setError(null);
    setFlash(null);
    try {
      const res = await famFetch<{ status?: string }>(`/api/v1/family/guardians/insights/publish?window_days=${insightWindow}`, {
        method: "POST",
        body: JSON.stringify({ window_days: insightWindow }),
      });
      setFlash(`Published deterministic family insights summary (${res.status ?? "ok"}).`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not publish insights.");
    } finally {
      setBusyAction(null);
    }
  }

  async function onRunMaintenance() {
    setBusyAction("maintenance");
    setError(null);
    setFlash(null);
    try {
      await famFetch("/api/v1/family/guardians/maintenance", { method: "POST", body: "{}" });
      setFlash("Ran consent expiry, request expiry, and overdue acknowledgement maintenance.");
      await loadAll(windowDays, insightWindow);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not run maintenance.");
    } finally {
      setBusyAction(null);
    }
  }

  const verifiedLinks = report?.links_by_status?.verified ?? 0;
  const pendingLinks = report?.links_by_status?.pending ?? 0;
  const openCasesTotal = Object.values(report?.open_cases ?? {}).reduce((s, n) => s + n, 0);
  const unackedTotal = Object.values(report?.unacknowledged_notices ?? {}).reduce((s, n) => s + n, 0);
  const denials7d = Object.values(report?.portal_denials_last_7_days ?? {}).reduce((s, n) => s + n, 0);

  return (
    <div className="space-y-6">
      {flash ? (
        <FamilyAlert tone="success" onDismiss={() => setFlash(null)}>
          {flash}
        </FamilyAlert>
      ) : null}
      {error ? (
        <FamilyAlert tone="error" onDismiss={() => setError(null)}>
          {error}
        </FamilyAlert>
      ) : null}

      {/* Top controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
            Consent window
            <select
              value={windowDays}
              onChange={(e) => setWindowDays(Number(e.target.value))}
              className={`${m4Input} w-32 py-1.5 text-xs`}
            >
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
              <option value={60}>60 days</option>
              <option value={90}>90 days</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
            Insights window
            <select
              value={insightWindow}
              onChange={(e) => setInsightWindow(Number(e.target.value))}
              className={`${m4Input} w-32 py-1.5 text-xs`}
            >
              <option value={7}>7 days</option>
              <option value={14}>14 days</option>
              <option value={30}>30 days</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll(windowDays, insightWindow)}
            disabled={loading}
            className={m4BtnGhost}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void onRunMaintenance()}
            disabled={busyAction !== null}
            className={m4BtnGhost}
          >
            <Wrench className="h-4 w-4" />
            {busyAction === "maintenance" ? "Running…" : "Run maintenance"}
          </button>
          <button
            type="button"
            onClick={() => void onPublishInsights()}
            disabled={busyAction !== null}
            className={m4BtnGold}
          >
            <Sparkles className="h-4 w-4" />
            {busyAction === "publish" ? "Publishing…" : "Publish insights"}
          </button>
        </div>
      </div>

      {/* KPI Row */}
      {loading ? (
        <FamilySkeleton rows={3} />
      ) : report ? (
        <>
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <FamilyStat
              label="Verified guardian links"
              value={verifiedLinks.toLocaleString()}
              hint={`${pendingLinks} pending · ${report.pending_verifications_over_7_days} over 7d`}
              icon={<Link2 className="h-4 w-4" />}
              tone="ok"
            />
            <FamilyStat
              label="Students without guardian"
              value={report.active_students_without_verified_guardian}
              hint={`${report.active_students_without_primary_guardian} without primary designation`}
              icon={<Users className="h-4 w-4" />}
              tone={report.active_students_without_verified_guardian > 0 ? "warn" : "ok"}
            />
            <FamilyStat
              label="Custody & open cases"
              value={`${report.active_custody_orders} / ${openCasesTotal}`}
              hint={`${report.restricted_links} restricted links`}
              icon={<Scale className="h-4 w-4" />}
              tone={openCasesTotal > 0 ? "bad" : report.active_custody_orders > 0 ? "warn" : "default"}
            />
            <FamilyStat
              label="Active pickups & consents"
              value={report.pickup_persons_active}
              hint={`${report.pending_consent_requests} pending consents · ${unackedTotal} unacked`}
              icon={<ShieldCheck className="h-4 w-4" />}
              tone="gold"
            />
          </div>

          {/* Quick-access operational cards */}
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                href: "/admin/families/profiles",
                title: "Guardians & Households",
                desc: `Manage profiles, multi-child families, siblings, and ${report.open_duplicate_candidates} open duplicate candidates.`,
                Icon: Users,
              },
              {
                href: "/admin/families/relationships",
                title: "Relationships & Access",
                desc: `Review ${pendingLinks} pending links, verify evidence, configure 11-category access, and audit ${denials7d} portal denials (7d).`,
                Icon: Link2,
              },
              {
                href: "/admin/families/custody",
                title: "Custody & Safeguarding",
                desc: `Principal-only governance for ${report.active_custody_orders} active custody orders and ${openCasesTotal} open cases.`,
                Icon: Scale,
              },
            ].map(({ href, title, desc, Icon }) => (
              <Link
                key={href}
                href={href}
                className="m4-kpi group flex flex-col justify-between rounded-2xl p-5"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-adm-navy/8 text-adm-navy">
                      <Icon className="h-4 w-4" />
                    </span>
                    <ArrowRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-adm-navy" />
                  </div>
                  <h3 className="mt-3 text-sm font-semibold text-adm-navy">{title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">{desc}</p>
                </div>
              </Link>
            ))}
          </div>

          {/* Deterministic Insights */}
          <FamilyCard
            title="Deterministic family insights"
            subtitle={
              insights
                ? `Window: ${insights.window_days}d · Data as of ${insights.as_of} · Last activity: ${formatDateTime(insights.freshness.last_activity_at)} · Every item requires human review`
                : "Rule-based operational alerts with evidence and confidence"
            }
            icon={<Sparkles className="h-4 w-4" />}
            action={
              insights ? (
                <StatusPill tone={insights.insights.length > 0 ? "warn" : "ok"}>
                  {insights.insights.length} active · {insights.skipped.length} skipped
                </StatusPill>
              ) : null
            }
          >
            {!insights || insights.insights.length === 0 ? (
              <FamilyEmpty
                icon={<CheckCircle2 className="h-5 w-5 text-emerald-600" />}
                title="No active family risk alerts"
                description={
                  insights && insights.skipped.length > 0
                    ? `${insights.skipped.length} rule(s) were skipped due to small sample sizes or unpublished notices — insufficient data never produces a false alert.`
                    : "All verified guardian links, consents, custody orders, and pickups are within normal thresholds."
                }
              />
            ) : (
              <div className="space-y-3">
                {insights.insights.map((ins) => (
                  <div
                    key={ins.rule_id}
                    className="rounded-xl border border-slate-200/85 bg-white/85 p-4 transition-colors hover:border-slate-300"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusPill tone={SEV_TONE[ins.severity] ?? "neutral"}>{ins.severity}</StatusPill>
                          <StatusPill tone="neutral" dot={false}>
                            confidence: {ins.confidence}
                          </StatusPill>
                          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                            {ins.rule_id}
                          </code>
                        </div>
                        <h3 className="mt-2 text-sm font-semibold text-adm-navy">{ins.title}</h3>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600">{ins.summary}</p>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                      <span className="text-slate-600">
                        <strong className="font-semibold text-adm-navy">Recommended workflow:</strong>{" "}
                        {ins.recommended_action.text}
                      </span>
                      <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                        {ins.recommended_action.api}
                      </code>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </FamilyCard>

          {/* Consent Coverage Breakdown */}
          <FamilyCard
            title="Consent coverage by purpose"
            subtitle={`Aggregate person-free totals with ${windowDays}-day expiry horizon`}
            icon={<FileCheck2 className="h-4 w-4" />}
            action={
              <Link href="/admin/families/consent" className={m4BtnPrimary}>
                Manage consents
              </Link>
            }
          >
            {Object.keys(report.consent_by_purpose).length === 0 ? (
              <FamilyEmpty
                icon={<FileCheck2 className="h-5 w-5" />}
                title="No consent records yet"
                description="Publish a consent notice and send requests in the Consent & Comms workspace."
              />
            ) : (
              <FamilyTable head={["Purpose", "Granted", "Expiring soon", "Denied", "Revoked"]}>
                {Object.entries(report.consent_by_purpose).map(([purpose, stats]) => (
                  <tr key={purpose} className="transition-colors hover:bg-slate-50/75">
                    <FamilyTd>
                      <span className="font-semibold capitalize text-adm-navy">{humanize(purpose)}</span>
                    </FamilyTd>
                    <FamilyTd className="font-semibold tabular-nums text-emerald-700">{stats.granted}</FamilyTd>
                    <FamilyTd className="tabular-nums text-amber-700">{stats.expiring_soon}</FamilyTd>
                    <FamilyTd className="tabular-nums text-slate-600">{stats.denied}</FamilyTd>
                    <FamilyTd className="tabular-nums text-rose-700">{stats.revoked}</FamilyTd>
                  </tr>
                ))}
              </FamilyTable>
            )}
          </FamilyCard>

          {/* Secondary Operational Signals */}
          <div className="grid gap-4 lg:grid-cols-2">
            <FamilyCard
              title="Unacknowledged notices"
              subtitle="Family dispatches awaiting or overdue for parent acknowledgement"
              icon={<Bell className="h-4 w-4" />}
            >
              {Object.keys(report.unacknowledged_notices).length === 0 ? (
                <p className="text-xs text-slate-500">No notices currently awaiting acknowledgement.</p>
              ) : (
                <div className="flex flex-wrap gap-3">
                  {Object.entries(report.unacknowledged_notices).map(([state, count]) => (
                    <div
                      key={state}
                      className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white px-4 py-2.5"
                    >
                      <Clock className="h-4 w-4 text-amber-600" />
                      <div>
                        <div className="text-xs capitalize text-slate-500">{humanize(state)}</div>
                        <div className="text-lg font-semibold tabular-nums text-adm-navy">{count}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </FamilyCard>

            <FamilyCard
              title="Portal access denials (last 7 days)"
              subtitle="Grouped by enforcement reason (no student or guardian PII)"
              icon={<ShieldAlert className="h-4 w-4" />}
              action={<StatusPill tone="neutral" dot={false}>Role: {role}</StatusPill>}
            >
              {Object.keys(report.portal_denials_last_7_days).length === 0 ? (
                <p className="text-xs text-slate-500">Zero portal access denials recorded in the last 7 days.</p>
              ) : (
                <div className="flex flex-wrap gap-2.5">
                  {Object.entries(report.portal_denials_last_7_days).map(([reason, count]) => (
                    <div
                      key={reason}
                      className="inline-flex items-center gap-2 rounded-xl border border-rose-200/80 bg-rose-50/60 px-3 py-2 text-xs"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                      <span className="font-medium text-rose-900">{humanize(reason)}</span>
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 font-semibold tabular-nums text-rose-800">
                        {count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </FamilyCard>
          </div>
        </>
      ) : (
        <FamilyEmpty icon={<LayoutDashboardIcon />} title="Family overview unavailable" />
      )}
    </div>
  );
}

function LayoutDashboardIcon() {
  return <Users className="h-5 w-5" />;
}
