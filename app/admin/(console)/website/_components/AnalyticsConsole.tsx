"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, Card, Empty, Field, Notice, Stat, Table, Td, btnGhost, btnPrimary, inputCls } from "@/components/admin/ui";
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

const MODE_META: Record<AnalyticsMode, { label: string; tone: "neutral" | "ok" | "gold"; desc: string }> = {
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
    void loadSettingsAndSummary(from, to);
  }, [from, to, loadSettingsAndSummary]);

  useEffect(() => {
    void loadTop(dimension, from, to);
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
    <div className="space-y-5">
      <Notice tone={settings.mode === "off" ? "warn" : "info"}>
        <strong>Zero-PII architecture:</strong> No cookies, IP addresses, user agents, or persistent visitor IDs are stored. Unique visitors use a daily-rotating one-way hash deleted after 2 days. Do Not Track and Global Privacy Control headers are honored automatically.
      </Notice>

      {flash ? <Notice tone="info">{flash}</Notice> : null}
      {error ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      {/* Date Range Controls */}
      <Card>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => applyPreset(7)} className={btnGhost}>Last 7 days</button>
            <button type="button" onClick={() => applyPreset(30)} className={btnGhost}>Last 30 days</button>
            <button type="button" onClick={() => applyPreset(90)} className={btnGhost}>Last 90 days</button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-medium text-adm-mute">
              From
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={`${inputCls} mt-1 w-40`} />
            </label>
            <label className="text-xs font-medium text-adm-mute">
              To
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={`${inputCls} mt-1 w-40`} />
            </label>
            <button type="button" onClick={() => { void loadSettingsAndSummary(from, to); void loadTop(dimension, from, to); }} className={btnPrimary}>
              Refresh
            </button>
          </div>
        </div>
      </Card>

      {/* KPI Row */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <Stat label="Page views" value={loading ? "…" : (summary?.totals.page_views ?? 0).toLocaleString("en-IN")} hint={`${from} to ${to}`} />
        </Card>
        <Card>
          <Stat label="Daily unique visitors" value={loading ? "…" : (summary?.totals.visitors ?? 0).toLocaleString("en-IN")} hint="Sum of daily unique hashes" />
        </Card>
        <Card>
          <Stat label="Tracked events" value={loading ? "…" : (summary?.totals.events ?? 0).toLocaleString("en-IN")} hint="Forms, CTAs & downloads" />
        </Card>
        <Card>
          <Stat
            label="Collection mode"
            value={<Badge tone={activeModeMeta.tone}>{activeModeMeta.label}</Badge>}
            hint={`Retention: ${settings.retention_days} days`}
          />
        </Card>
      </div>

      {/* Daily Trend Bar Visualization */}
      <Card title="Daily traffic trend">
        {loading ? (
          <div className="h-44 animate-pulse rounded-lg bg-slate-100" />
        ) : !summary || summary.by_day.length === 0 ? (
          <Empty>
            {settings.mode === "off"
              ? "Analytics collection is currently turned off. A Principal can enable it in the settings panel below."
              : "No traffic recorded in the selected date range."}
          </Empty>
        ) : (
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-4 text-xs text-adm-mute">
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-adm-navy" />Page views</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-adm-gold" />Unique visitors</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" />Events</span>
            </div>
            <div className="overflow-x-auto pb-2">
              <div className="flex h-48 min-w-[480px] items-end gap-1.5 border-b border-adm-line px-1 pt-4">
                {summary.by_day.map((row) => {
                  const pvPct = Math.max(2, Math.round((row.page_views / maxDayViews) * 100));
                  const visPct = Math.max(2, Math.round((row.visitors / maxDayViews) * 100));
                  const evPct = Math.max(2, Math.round((row.events / maxDayViews) * 100));
                  return (
                    <div
                      key={row.day}
                      className="group relative flex flex-1 flex-col items-center justify-end h-full"
                      title={`${formatDate(row.day)} · ${row.page_views} views · ${row.visitors} visitors · ${row.events} events`}
                    >
                      <div className="flex h-full w-full items-end justify-center gap-0.5">
                        <div className="w-1/3 rounded-t bg-adm-navy/90 transition-all group-hover:bg-adm-navy" style={{ height: `${pvPct}%` }} />
                        <div className="w-1/3 rounded-t bg-adm-gold/90 transition-all group-hover:bg-adm-gold" style={{ height: `${visPct}%` }} />
                        <div className="w-1/3 rounded-t bg-emerald-600/80 transition-all group-hover:bg-emerald-600" style={{ height: `${evPct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="mt-1.5 flex justify-between text-[11px] text-adm-mute">
                <span>{formatDate(summary.by_day[0]?.day)}</span>
                <span>{summary.by_day.length} days shown</span>
                <span>{formatDate(summary.by_day[summary.by_day.length - 1]?.day)}</span>
              </div>
            </div>
            {summary.note ? <p className="mt-2 text-xs text-adm-mute">{summary.note}</p> : null}
          </div>
        )}
      </Card>

      {/* Top Breakdown */}
      <Card title="Top traffic breakdown">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Analytics dimensions">
            {DIMENSIONS.map((d) => (
              <button
                key={d.id}
                type="button"
                role="tab"
                aria-selected={dimension === d.id}
                onClick={() => setDimension(d.id)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  dimension === d.id ? "bg-adm-navy text-white" : "border border-adm-line bg-white text-adm-ink hover:bg-adm-canvas"
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={topSearch}
            onChange={(e) => setTopSearch(e.target.value)}
            placeholder="Filter results…"
            className={`${inputCls} sm:max-w-xs`}
            aria-label="Filter breakdown results"
          />
        </div>

        {topLoading ? (
          <div className="space-y-2 py-4">
            <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
          </div>
        ) : filteredTop.length === 0 ? (
          <Empty>No breakdown entries for this dimension and date range.</Empty>
        ) : (
          <Table head={[DIMENSIONS.find((d) => d.id === dimension)?.label ?? "Item", "Share", "Hits"]}>
            {filteredTop.map((item) => {
              const pct = Math.max(2, Math.round((item.hits / maxTopHits) * 100));
              const label = item.value === "" ? (dimension === "page" ? "/ (Home page)" : "(direct)") : item.value;
              return (
                <tr key={`${dimension}-${item.value}`}>
                  <Td className="font-medium text-adm-navy">{label}</Td>
                  <Td className="w-1/2">
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-adm-navy" style={{ width: `${pct}%` }} />
                    </div>
                  </Td>
                  <Td className="text-right tabular-nums font-semibold text-adm-ink">{item.hits.toLocaleString("en-IN")}</Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>

      {/* Principal Privacy & Retention Settings */}
      <Card title="Privacy & retention settings">
        {!canConfigure ? (
          <p className="text-sm text-adm-mute">
            Current mode: <strong>{activeModeMeta.label}</strong> ({settings.retention_days} days retention). Only a Principal can modify analytics privacy settings.
          </p>
        ) : (
          <form onSubmit={saveSettings} className="grid gap-4 sm:grid-cols-3 sm:items-end">
            <Field label="Collection mode" hint={MODE_META[draftMode].desc}>
              <select
                value={draftMode}
                onChange={(e) => setDraftMode(e.target.value as AnalyticsMode)}
                className={inputCls}
                disabled={savingSettings}
              >
                <option value="off">Off (disabled)</option>
                <option value="aggregate_only">Aggregate only (cookieless)</option>
                <option value="consent_required">Consent required</option>
              </select>
            </Field>
            <Field label="Retention window (days)" hint="Allowed: 30 to 730 days. Older counters are purged daily.">
              <input
                type="number"
                min={30}
                max={730}
                value={draftRetention}
                onChange={(e) => setDraftRetention(Number(e.target.value))}
                className={inputCls}
                disabled={savingSettings}
                required
              />
            </Field>
            <div>
              <button type="submit" className={btnPrimary} disabled={savingSettings}>
                {savingSettings ? "Saving…" : "Save privacy settings"}
              </button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
