"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  Calendar,
  Eye,
  Lock,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Users,
} from "lucide-react";
import {
  formatDate,
  isPrincipal,
  isoDateOffset,
  siteFetch,
  validateDateRange,
  type AnalyticsDimension,
  type AnalyticsMode,
  type AnalyticsSettings,
  type AnalyticsSummary,
  type AnalyticsTopItem,
} from "../_lib/api";
import {
  SegmentedTabs,
  StatusPill,
  StudioAlert,
  StudioCard,
  StudioEmpty,
  StudioField,
  StudioSkeleton,
  StudioStat,
  StudioTable,
  StudioTd,
  m1BtnGhost,
  m1BtnPrimary,
  m1Input,
  type PillTone,
} from "./StudioUI";

const MODE_META: Record<AnalyticsMode, { label: string; tone: PillTone; desc: string }> = {
  off: { label: "Off", tone: "neutral", desc: "No analytics hits are recorded for your public site." },
  aggregate_only: {
    label: "Aggregate only",
    tone: "ok",
    desc: "Cookieless daily counters without visitor identifiers. Honors Do Not Track & Global Privacy Control.",
  },
  consent_required: {
    label: "Consent required",
    tone: "gold",
    desc: "Records hits only when the visitor explicitly grants analytics consent.",
  },
};

const DIMENSIONS: Array<{ id: AnalyticsDimension; label: string }> = [
  { id: "page", label: "Top pages" },
  { id: "referrer", label: "Referrers" },
  { id: "campaign", label: "Campaigns" },
  { id: "event", label: "Events" },
  { id: "device", label: "Devices" },
];

export function AnalyticsConsole({ role }: { role: string }) {
  const canConfigure = isPrincipal(role);

  const [from, setFrom] = useState(() => isoDateOffset(29));
  const [to, setTo] = useState(() => isoDateOffset(0));
  const [dimension, setDimension] = useState<AnalyticsDimension>("page");
  const [topSearch, setTopSearch] = useState("");

  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [topItems, setTopItems] = useState<AnalyticsTopItem[]>([]);
  const [settings, setSettings] = useState<AnalyticsSettings>({ mode: "off", retention_days: 395 });
  const [draftMode, setDraftMode] = useState<AnalyticsMode>("off");
  const [draftRetention, setDraftRetention] = useState<number>(395);

  const [loading, setLoading] = useState(true);
  const [topLoading, setTopLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const loadSettingsAndSummary = useCallback(async (f: string, t: string) => {
    const rangeErr = validateDateRange(f, t);
    if (rangeErr) {
      setError(rangeErr);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [sumRes, setRes] = await Promise.all([
        siteFetch<AnalyticsSummary>(`/api/v1/site/analytics/summary?from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}`),
        siteFetch<AnalyticsSettings>("/api/v1/site/analytics/settings"),
      ]);
      setSummary(sumRes);
      setSettings(setRes);
      setDraftMode(setRes.mode);
      setDraftRetention(setRes.retention_days);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load analytics.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTop = useCallback(async (dim: AnalyticsDimension, f: string, t: string) => {
    const rangeErr = validateDateRange(f, t);
    if (rangeErr) return;
    setTopLoading(true);
    try {
      const res = await siteFetch<{ items: AnalyticsTopItem[] }>(
        `/api/v1/site/analytics/top?dimension=${encodeURIComponent(dim)}&from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}&limit=25`,
      );
      setTopItems(Array.isArray(res.items) ? res.items : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load breakdown.");
    } finally {
      setTopLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadSettingsAndSummary(from, to);
    });
    return () => {
      active = false;
    };
  }, [from, to, loadSettingsAndSummary]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadTop(dimension, from, to);
    });
    return () => {
      active = false;
    };
  }, [dimension, from, to, loadTop]);

  function applyPreset(days: number) {
    setFrom(isoDateOffset(days - 1));
    setTo(isoDateOffset(0));
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFlash(null);
    const days = Number(draftRetention);
    if (!Number.isInteger(days) || days < 30 || days > 730) {
      setError("Retention window must be between 30 and 730 days.");
      return;
    }
    setSavingSettings(true);
    try {
      await siteFetch<{ ok: true }>("/api/v1/site/analytics/settings", {
        method: "PUT",
        body: JSON.stringify({ mode: draftMode, retention_days: days }),
      });
      setSettings({ mode: draftMode, retention_days: days });
      setFlash("Privacy-safe analytics settings saved.");
      await loadSettingsAndSummary(from, to);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save analytics settings.");
    } finally {
      setSavingSettings(false);
    }
  }

  const filteredTop = useMemo(() => {
    const q = topSearch.trim().toLowerCase();
    if (!q) return topItems;
    return topItems.filter((item) => item.value.toLowerCase().includes(q));
  }, [topItems, topSearch]);

  const maxDayViews = useMemo(() => {
    const days = summary?.by_day ?? [];
    return Math.max(1, ...days.map((d) => Math.max(d.page_views, d.visitors, d.events)));
  }, [summary]);

  const maxTopHits = useMemo(() => Math.max(1, ...topItems.map((i) => i.hits)), [topItems]);

  const activeModeMeta = MODE_META[settings.mode];

  return (
    <div className="space-y-6">
      <StudioAlert tone={settings.mode === "off" ? "warn" : "info"}>
        <strong>Zero-PII architecture:</strong> No cookies, IP addresses, user agents, or persistent visitor IDs are stored. Unique visitors use a daily-rotating one-way hash deleted after 2 days. Do Not Track and Global Privacy Control headers are honored automatically.
      </StudioAlert>

      {flash ? <StudioAlert tone="success" onDismiss={() => setFlash(null)}>{flash}</StudioAlert> : null}
      {error ? <StudioAlert tone="error" onDismiss={() => setError(null)}>{error}</StudioAlert> : null}

      {/* Date Range Controls */}
      <StudioCard>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 mr-1">
              <Calendar className="h-3.5 w-3.5" />
              Range
            </span>
            <button type="button" onClick={() => applyPreset(7)} className={m1BtnGhost}>Last 7 days</button>
            <button type="button" onClick={() => applyPreset(30)} className={m1BtnGhost}>Last 30 days</button>
            <button type="button" onClick={() => applyPreset(90)} className={m1BtnGhost}>Last 90 days</button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-semibold text-slate-600">
              From
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={`${m1Input} mt-1 w-40`} />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              To
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={`${m1Input} mt-1 w-40`} />
            </label>
            <button
              type="button"
              onClick={() => {
                void loadSettingsAndSummary(from, to);
                void loadTop(dimension, from, to);
              }}
              className={m1BtnPrimary}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </StudioCard>

      {/* KPI Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StudioStat
          label="Page views"
          value={loading ? "…" : (summary?.totals.page_views ?? 0).toLocaleString("en-IN")}
          hint={`${from} to ${to}`}
          icon={<Eye className="h-4 w-4" />}
        />
        <StudioStat
          label="Daily unique visitors"
          value={loading ? "…" : (summary?.totals.visitors ?? 0).toLocaleString("en-IN")}
          hint="Sum of daily unique hashes"
          tone="gold"
          icon={<Users className="h-4 w-4" />}
        />
        <StudioStat
          label="Tracked events"
          value={loading ? "…" : (summary?.totals.events ?? 0).toLocaleString("en-IN")}
          hint="Forms, CTAs & downloads"
          tone="ok"
          icon={<Activity className="h-4 w-4" />}
        />
        <StudioStat
          label="Collection mode"
          value={<StatusPill tone={activeModeMeta.tone}>{activeModeMeta.label}</StatusPill>}
          hint={`Retention: ${settings.retention_days} days`}
          icon={<ShieldCheck className="h-4 w-4" />}
        />
      </div>

      {/* Daily Trend Bar Visualization */}
      <StudioCard
        title="Daily traffic trend"
        subtitle="Hover over any day column to inspect page views, unique daily visitors and tracked events."
        icon={<BarChart3 className="h-4 w-4" />}
      >
        {loading ? (
          <StudioSkeleton rows={3} />
        ) : !summary || summary.by_day.length === 0 ? (
          <StudioEmpty
            icon={<BarChart3 className="h-5 w-5" />}
            title={settings.mode === "off" ? "Analytics collection is turned off" : "No traffic recorded"}
            description={
              settings.mode === "off"
                ? "A Principal can enable privacy-safe analytics in the settings panel below."
                : "No visits or events were recorded in the selected date range."
            }
          />
        ) : (
          <div>
            <div className="mb-4 flex flex-wrap items-center gap-5 text-xs font-medium text-slate-600">
              <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-adm-navy" />Page views</span>
              <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-adm-gold" />Unique visitors</span>
              <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" />Events</span>
            </div>
            <div className="m1-scrollbar overflow-x-auto pb-2">
              <div className="flex h-52 min-w-[480px] items-end gap-1.5 rounded-xl border border-slate-100 bg-slate-50/60 px-3 pb-2 pt-5">
                {summary.by_day.map((row) => {
                  const pvPct = Math.max(3, Math.round((row.page_views / maxDayViews) * 100));
                  const visPct = Math.max(3, Math.round((row.visitors / maxDayViews) * 100));
                  const evPct = Math.max(3, Math.round((row.events / maxDayViews) * 100));
                  return (
                    <div
                      key={row.day}
                      className="group relative flex h-full flex-1 flex-col items-center justify-end"
                      title={`${formatDate(row.day)} · ${row.page_views} views · ${row.visitors} visitors · ${row.events} events`}
                    >
                      <svg
                        viewBox="0 0 36 100"
                        preserveAspectRatio="none"
                        className="h-full w-full"
                        aria-hidden="true"
                      >
                        <rect
                          x={1}
                          y={100 - pvPct}
                          width={10}
                          height={pvPct}
                          rx={2}
                          className="fill-adm-navy/85 transition-all group-hover:fill-adm-navy"
                        />
                        <rect
                          x={13}
                          y={100 - visPct}
                          width={10}
                          height={visPct}
                          rx={2}
                          className="fill-adm-gold/85 transition-all group-hover:fill-adm-gold"
                        />
                        <rect
                          x={25}
                          y={100 - evPct}
                          width={10}
                          height={evPct}
                          rx={2}
                          className="fill-emerald-600/80 transition-all group-hover:fill-emerald-600"
                        />
                      </svg>
                    </div>
                  );
                })}
              </div>
              <div className="mt-2 flex justify-between text-[11px] font-medium text-slate-500">
                <span>{formatDate(summary.by_day[0]?.day)}</span>
                <span>{summary.by_day.length} days shown</span>
                <span>{formatDate(summary.by_day[summary.by_day.length - 1]?.day)}</span>
              </div>
            </div>
            {summary.note ? <p className="mt-2 text-xs text-slate-500">{summary.note}</p> : null}
          </div>
        )}
      </StudioCard>

      {/* Top Breakdown */}
      <StudioCard title="Top traffic breakdown" subtitle="Compare top pages, referring domains, UTM campaigns, events and device classes.">
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <SegmentedTabs items={DIMENSIONS} value={dimension} onChange={setDimension} ariaLabel="Analytics dimensions" />
          <div className="relative lg:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={topSearch}
              onChange={(e) => setTopSearch(e.target.value)}
              placeholder="Filter breakdown…"
              className={`${m1Input} pl-9`}
              aria-label="Filter breakdown results"
            />
          </div>
        </div>

        {topLoading ? (
          <StudioSkeleton rows={3} />
        ) : filteredTop.length === 0 ? (
          <StudioEmpty title="No breakdown entries" description="Try another dimension or widen the selected date range." />
        ) : (
          <StudioTable head={[DIMENSIONS.find((d) => d.id === dimension)?.label ?? "Item", "Relative share", "Hits"]}>
            {filteredTop.map((item) => {
              const pct = Math.max(2, Math.round((item.hits / maxTopHits) * 100));
              const label = item.value === "" ? (dimension === "page" ? "/ (Home page)" : "(direct)") : item.value;
              return (
                <tr key={`${dimension}-${item.value}`} className="transition-colors hover:bg-slate-50/70">
                  <StudioTd className="font-semibold text-adm-navy">{label}</StudioTd>
                  <StudioTd className="w-1/2">
                    <progress
                      value={pct}
                      max={100}
                      aria-label={`${label}: ${pct}%`}
                      className="h-2.5 w-full appearance-none overflow-hidden rounded-full [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-slate-100 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-adm-navy [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-adm-navy"
                    />
                  </StudioTd>
                  <StudioTd className="text-right font-semibold tabular-nums text-slate-900">{item.hits.toLocaleString("en-IN")}</StudioTd>
                </tr>
              );
            })}
          </StudioTable>
        )}
      </StudioCard>

      {/* Principal Privacy & Retention Settings */}
      <StudioCard
        title="Privacy & retention settings"
        subtitle="Controlled exclusively by the school Principal. Counters older than the retention window are purged daily."
        icon={<Settings2 className="h-4 w-4" />}
      >
        {!canConfigure ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-sm text-slate-600">
            <Lock className="h-4 w-4 text-slate-400" />
            <span>
              Current mode: <strong className="text-adm-navy">{activeModeMeta.label}</strong> ({settings.retention_days} days retention). Only a Principal can modify analytics privacy settings.
            </span>
          </div>
        ) : (
          <form onSubmit={saveSettings} className="grid gap-4 sm:grid-cols-3 sm:items-end">
            <StudioField label="Collection mode" hint={MODE_META[draftMode].desc}>
              <select
                value={draftMode}
                onChange={(e) => setDraftMode(e.target.value as AnalyticsMode)}
                className={m1Input}
                disabled={savingSettings}
              >
                <option value="off">Off (disabled)</option>
                <option value="aggregate_only">Aggregate only (cookieless)</option>
                <option value="consent_required">Consent required</option>
              </select>
            </StudioField>
            <StudioField label="Retention window (days)" hint="Allowed: 30 to 730 days.">
              <input
                type="number"
                min={30}
                max={730}
                value={draftRetention}
                onChange={(e) => setDraftRetention(Number(e.target.value))}
                className={m1Input}
                disabled={savingSettings}
                required
              />
            </StudioField>
            <div>
              <button type="submit" className={m1BtnPrimary} disabled={savingSettings}>
                {savingSettings ? "Saving…" : "Save privacy settings"}
              </button>
            </div>
          </form>
        )}
      </StudioCard>
    </div>
  );
}
