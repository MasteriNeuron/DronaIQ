"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  History,
  Play,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
} from "lucide-react";
import { PortalApiError } from "@/lib/portal/api";
import { formatIstDateTime } from "@/lib/portal/format";
import { fetchOpsAlerts, fetchOpsSummary, triggerOpsScan } from "./api";
import { OpsAlertActionDrawer } from "./OpsAlertActionDrawer";
import { OpsAlertQueue } from "./OpsAlertQueue";
import { OpsDataHealthPanel } from "./OpsDataHealthPanel";
import { OpsDomainGrid } from "./OpsDomainGrid";
import { OpsHealthScoreCard } from "./OpsHealthScoreCard";
import { OpsRulesDrawer } from "./OpsRulesDrawer";
import { OpsScanHistoryDrawer } from "./OpsScanHistoryDrawer";
import type {
  OpsAlert,
  OpsAlertStatus,
  OpsDomain,
  OpsSeverity,
  OpsSummaryResponse,
} from "./types";

export interface OpsIntelligenceDashboardProps {
  schoolName?: string;
  canManage?: boolean;
  className?: string;
}

export function OpsIntelligenceDashboard({
  schoolName,
  canManage = true,
  className = "",
}: OpsIntelligenceDashboardProps) {
  const [summary, setSummary] = useState<OpsSummaryResponse | null>(null);
  const [alerts, setAlerts] = useState<OpsAlert[]>([]);

  const [domainFilter, setDomainFilter] = useState<OpsDomain | "all">("all");
  const [severityFilter, setSeverityFilter] = useState<OpsSeverity | "all">("all");
  const [statusFilter, setStatusFilter] = useState<
    OpsAlertStatus | "active" | "all"
  >("active");

  const [loading, setLoading] = useState(true);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [scanning, setScanning] = useState(false);

  const [authState, setAuthState] = useState<"ok" | "unauthorized" | "forbidden">("ok");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<{
    tone: "info" | "warning" | "success" | "error";
    text: string;
  } | null>(null);

  const [activeAlert, setActiveAlert] = useState<OpsAlert | null>(null);
  const [runsDrawerOpen, setRunsDrawerOpen] = useState(false);
  const [rulesDrawerOpen, setRulesDrawerOpen] = useState(false);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const buildAlertQuery = useCallback(
    () => ({
      domain: domainFilter === "all" ? undefined : domainFilter,
      severity: severityFilter === "all" ? undefined : severityFilter,
      ...(statusFilter === "active"
        ? { active: true }
        : statusFilter === "all"
          ? {}
          : { status: statusFilter }),
      limit: 100,
    }),
    [domainFilter, severityFilter, statusFilter]
  );

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const [summaryRes, alertsRes] = await Promise.all([
          fetchOpsSummary(signal),
          fetchOpsAlerts(buildAlertQuery(), signal),
        ]);
        if (!mountedRef.current) return;
        setLoadError(null);
        setAuthState("ok");
        setSummary(summaryRes);
        setAlerts(alertsRes.items ?? []);
        if (summaryRes.last_run?.status === "running") {
          setScanning(true);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (err instanceof PortalApiError) {
          if (err.kind === "unauthorized") {
            setAuthState("unauthorized");
            return;
          }
          if (err.kind === "forbidden") {
            setAuthState("forbidden");
            return;
          }
          setLoadError(err.message);
        } else {
          setLoadError("Unable to load Campus Operations Intelligence.");
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [buildAlertQuery]
  );

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function run() {
      try {
        const [summaryRes, alertsRes] = await Promise.all([
          fetchOpsSummary(controller.signal),
          fetchOpsAlerts(buildAlertQuery(), controller.signal),
        ]);
        if (!active || !mountedRef.current) return;
        setLoadError(null);
        setAuthState("ok");
        setSummary(summaryRes);
        setAlerts(alertsRes.items ?? []);
        if (summaryRes.last_run?.status === "running") {
          setScanning(true);
        }
      } catch (err) {
        if (!active) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (err instanceof PortalApiError) {
          if (err.kind === "unauthorized") {
            setAuthState("unauthorized");
            return;
          }
          if (err.kind === "forbidden") {
            setAuthState("forbidden");
            return;
          }
          setLoadError(err.message);
        } else {
          setLoadError("Unable to load Campus Operations Intelligence.");
        }
      } finally {
        if (active && mountedRef.current) {
          setLoading(false);
        }
      }
    }

    void run();
    return () => {
      active = false;
      controller.abort();
    };
  }, [buildAlertQuery]);

  const refreshAlertsOnly = useCallback(async () => {
    setAlertsLoading(true);
    try {
      const res = await fetchOpsAlerts(buildAlertQuery());
      if (mountedRef.current) {
        setAlerts(res.items ?? []);
      }
    } catch (err) {
      if (err instanceof PortalApiError && err.kind === "unauthorized") {
        setAuthState("unauthorized");
      }
    } finally {
      if (mountedRef.current) {
        setAlertsLoading(false);
      }
    }
  }, [buildAlertQuery]);

  async function handleRunScan() {
    if (scanning || !canManage) return;
    setScanning(true);
    setBannerMessage(null);
    try {
      const result = await triggerOpsScan();
      await loadAll();
      setBannerMessage({
        tone: "success",
        text: `Campus scan completed (${result.alerts.created} new, ${result.alerts.updated} updated, ${result.alerts.auto_cleared} auto-cleared).`,
      });
    } catch (err) {
      if (err instanceof PortalApiError && err.status === 409) {
        setBannerMessage({
          tone: "warning",
          text: "A campus scan is already running for this school.",
        });
      } else if (err instanceof PortalApiError && err.kind === "unauthorized") {
        setAuthState("unauthorized");
      } else if (err instanceof PortalApiError) {
        setBannerMessage({ tone: "error", text: err.message });
      } else {
        setBannerMessage({
          tone: "error",
          text: "Scan could not be completed. Please try again.",
        });
      }
    } finally {
      if (mountedRef.current) {
        setScanning(false);
      }
    }
  }

  function handleAlertUpdated(updated: OpsAlert) {
    setAlerts((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item))
    );
    setActiveAlert(updated);
    void loadAll();
  }

  if (authState === "unauthorized") {
    return (
      <div
        className={`rounded-3xl border border-[#E4E8F1] bg-white p-8 text-center shadow-xs ${className}`}
      >
        <ShieldAlert className="mx-auto h-8 w-8 text-[#4958C8]" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-bold text-[#202B45]">Session Expired</h2>
        <p className="mt-1.5 text-sm text-[#64748B]">
          Your authenticated school session is no longer active. Sign in to resume.
        </p>
        <Link
          href="/login"
          className="mt-5 inline-flex items-center rounded-full bg-[#4958C8] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#5867D9]"
        >
          Sign In to Portal
        </Link>
      </div>
    );
  }

  if (authState === "forbidden") {
    return (
      <div
        className={`rounded-3xl border border-[#E56E70]/45 bg-[#FCE9E5]/60 p-8 text-center ${className}`}
      >
        <ShieldAlert className="mx-auto h-8 w-8 text-[#B91C1C]" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-bold text-[#202B45]">
          Access Not Permitted
        </h2>
        <p className="mt-1.5 text-sm text-[#64748B]">
          Campus Operations Intelligence requires Principal, Admin Staff, or Super Admin
          access with the Operational Intelligence entitlement enabled.
        </p>
      </div>
    );
  }

  return (
    <div className={`space-y-6 bg-[#F3F5FB] text-[#202B45] ${className}`}>
      {/* Executive Glass Command Header */}
      <header className="sticky top-2 z-20 rounded-2xl border border-white/70 bg-white/75 px-5 py-4 shadow-sm backdrop-blur-xl sm:px-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#101B36] text-[#35BDD0]">
                <Activity className="h-4 w-4" aria-hidden="true" />
              </span>
              <h1 className="text-xl font-bold tracking-tight text-[#202B45] sm:text-2xl">
                Campus Operations Intelligence
              </h1>
              {schoolName?.trim() ? (
                <span className="inline-flex items-center rounded-full border border-[#E4E8F1] bg-[#F3F5FB] px-3 py-0.5 text-xs font-semibold text-[#293B69]">
                  {schoolName.trim()}
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-[#64748B]">
              Live operational health, exceptions and institutional readiness.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E8F1] bg-white px-3.5 py-2 text-xs font-semibold text-[#202B45] transition hover:border-[#4958C8] hover:text-[#4958C8] disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => setRunsDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E8F1] bg-white px-3.5 py-2 text-xs font-semibold text-[#202B45] transition hover:border-[#4958C8] hover:text-[#4958C8]"
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Scan History</span>
            </button>

            <button
              type="button"
              onClick={() => setRulesDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E8F1] bg-white px-3.5 py-2 text-xs font-semibold text-[#202B45] transition hover:border-[#4958C8] hover:text-[#4958C8]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Rules</span>
            </button>

            {canManage ? (
              <button
                type="button"
                onClick={handleRunScan}
                disabled={scanning || loading}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#4958C8] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#5867D9] disabled:opacity-60"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{scanning ? "Scanning..." : "Run Campus Scan"}</span>
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Banners (errors, 409 notices, stale snapshot warning) */}
      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E56E70]/55 bg-[#FCE9E5] px-5 py-4 text-xs font-semibold text-[#B91C1C]"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {loadError}
          </span>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#202B45]"
          >
            Retry
          </button>
        </div>
      ) : null}

      {bannerMessage ? (
        <div
          role={bannerMessage.tone === "error" ? "alert" : "status"}
          className={`rounded-2xl border px-5 py-3.5 text-xs font-semibold ${
            bannerMessage.tone === "success"
              ? "border-[#16A085]/45 bg-[#DDF3E9] text-[#0F766E]"
              : bannerMessage.tone === "warning"
                ? "border-[#E6A23C]/55 bg-[#FFF2DA] text-[#9A5B04]"
                : bannerMessage.tone === "error"
                  ? "border-[#E56E70]/55 bg-[#FCE9E5] text-[#B91C1C]"
                  : "border-[#35BDD0]/50 bg-[#E7F6FC] text-[#0E7490]"
          }`}
        >
          {bannerMessage.text}
        </div>
      ) : null}

      {summary?.snapshot?.stale ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E6A23C]/55 bg-[#FFF2DA] px-5 py-3.5 text-xs font-semibold text-[#9A5B04]"
        >
          <span>
            Latest snapshot is {summary.snapshot.age_days} days old (computed{" "}
            {formatIstDateTime(summary.snapshot.computed_at)}). Run a fresh scan for current
            posture.
          </span>
          {canManage ? (
            <button
              type="button"
              onClick={handleRunScan}
              disabled={scanning}
              className="rounded-full bg-[#202B45] px-3.5 py-1.5 text-xs font-semibold text-white"
            >
              Run Fresh Scan
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Main Content */}
      {loading ? (
        <div className="space-y-5" aria-busy="true">
          <div className="h-56 animate-pulse rounded-3xl bg-[#101B36]/20" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-40 animate-pulse rounded-2xl bg-white" />
            ))}
          </div>
        </div>
      ) : summary ? (
        summary.has_snapshot === false ? (
          <div className="rounded-3xl border border-[#E4E8F1] bg-white p-10 text-center shadow-xs">
            <Activity className="mx-auto h-10 w-10 text-[#4958C8]" aria-hidden="true" />
            <h2 className="mt-4 text-xl font-bold text-[#202B45]">
              No campus scan has been run yet.
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-sm text-[#64748B]">
              {summary.message ||
                "Run your school's first deterministic operational scan across staffing, gate, welfare, inventory, library, and fixed assets."}
            </p>
            {canManage ? (
              <button
                type="button"
                onClick={handleRunScan}
                disabled={scanning}
                className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#4958C8] px-6 py-3 text-xs font-semibold text-white transition hover:bg-[#5867D9] disabled:opacity-60"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>{scanning ? "Running First Scan..." : "Run Campus Scan"}</span>
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <OpsHealthScoreCard summary={summary} scanning={scanning} />
            <OpsDomainGrid
              summary={summary}
              selectedDomain={domainFilter}
              onSelectDomain={setDomainFilter}
            />
            <OpsDataHealthPanel summary={summary} />
            <OpsAlertQueue
              alerts={alerts}
              loading={alertsLoading}
              domainFilter={domainFilter}
              severityFilter={severityFilter}
              statusFilter={statusFilter}
              onChangeDomain={setDomainFilter}
              onChangeSeverity={setSeverityFilter}
              onChangeStatus={setStatusFilter}
              onInspectAlert={setActiveAlert}
            />
          </>
        )
      ) : null}

      {/* Slide-over Drawers */}
      <OpsAlertActionDrawer
        alert={activeAlert}
        relatedAlerts={alerts}
        canManage={canManage}
        onClose={() => setActiveAlert(null)}
        onSelectRelated={(id) => {
          const found = alerts.find((a) => a.id === id);
          if (found) setActiveAlert(found);
        }}
        onAlertUpdated={handleAlertUpdated}
        onConflictRefresh={async () => {
          await refreshAlertsOnly();
          const refreshed = await fetchOpsAlerts(buildAlertQuery());
          const latest = refreshed.items.find((i) => i.id === activeAlert?.id);
          if (latest) setActiveAlert(latest);
        }}
      />

      <OpsScanHistoryDrawer
        open={runsDrawerOpen}
        onClose={() => setRunsDrawerOpen(false)}
      />

      <OpsRulesDrawer
        open={rulesDrawerOpen}
        canManage={canManage}
        onClose={() => setRulesDrawerOpen(false)}
        onRuleSaved={() => {
          void loadAll();
        }}
      />
    </div>
  );
}
