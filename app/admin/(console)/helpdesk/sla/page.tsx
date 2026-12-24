"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Banner,
  EmptyState,
  GlassCard,
  PageHero,
  PriorityBadge,
  SlaBadge,
  StatusPill,
} from "../_components/HelpdeskUI";
import {
  HdkApiError,
  deriveHdkCapabilities,
  formatClockMinute,
  formatDateTime,
  formatMinutes,
  formatShortId,
  hdkApi,
  type HdkCalendar,
  type HdkMyDuties,
  type HdkPriority,
  type HdkSlaOverviewRow,
  type HdkSlaPolicy,
} from "../_lib/api";

export default function SlaManagementPage() {
  const [me, setMe] = useState<HdkMyDuties | null>(null);
  const [calendars, setCalendars] = useState<HdkCalendar[]>([]);
  const [policies, setPolicies] = useState<HdkSlaPolicy[]>([]);
  const [overview, setOverview] = useState<HdkSlaOverviewRow[]>([]);
  const [stateFilter, setStateFilter] = useState<"" | "at_risk" | "breached" | "paused">("");

  // Calendar create
  const [calName, setCalName] = useState("");
  const [calCampus, setCalCampus] = useState("");
  const [calStartMin, setCalStartMin] = useState(480);
  const [calEndMin, setCalEndMin] = useState(960);
  const [calDefault, setCalDefault] = useState(false);
  const [calHolidayDay, setCalHolidayDay] = useState("");
  const [calHolidayLabel, setCalHolidayLabel] = useState("");
  const [calHolidays, setCalHolidays] = useState<Array<{ day: string; label: string }>>([]);

  // Policy create
  const [polName, setPolName] = useState("");
  const [polCalId, setPolCalId] = useState("");
  const [polPauseThirdParty, setPolPauseThirdParty] = useState(true);
  const [urgentFr, setUrgentFr] = useState(30);
  const [urgentRes, setUrgentRes] = useState(240);
  const [highFr, setHighFr] = useState(60);
  const [highRes, setHighRes] = useState(480);
  const [normalFr, setNormalFr] = useState(240);
  const [normalRes, setNormalRes] = useState(1440);
  const [lowFr, setLowFr] = useState(480);
  const [lowRes, setLowRes] = useState(2880);
  const [atRiskPct, setAtRiskPct] = useState(80);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myRes, cRes, pRes, oRes] = await Promise.all([
        hdkApi.myDuties(),
        hdkApi.calendars().catch(() => []),
        hdkApi.slaPolicies().catch(() => []),
        hdkApi.slaOverview({ state: stateFilter || undefined }).catch(() => []),
      ]);
      setMe(myRes);
      setCalendars(cRes);
      setPolicies(pRes);
      setOverview(oRes);
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Failed to load SLA data.");
    } finally {
      setLoading(false);
    }
  }, [stateFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const caps = deriveHdkCapabilities(me);

  async function handleCreateCalendar(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await hdkApi.createCalendar({
        name: calName.trim(),
        campus_id: calCampus.trim() || undefined,
        work_days: [1, 2, 3, 4, 5, 6],
        start_min: calStartMin,
        end_min: calEndMin,
        is_default: calDefault,
        holidays: calHolidays.length > 0 ? calHolidays : undefined,
      });
      setCalName("");
      setCalCampus("");
      setCalHolidays([]);
      setNotice("Business-hours calendar created (Asia/Kolkata).");
      await load();
    } catch (err) {
      setError(err instanceof HdkApiError ? err.message : "Unable to create calendar.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreatePolicy(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const targets: Array<{ priority: HdkPriority; first_response_min: number; resolution_min: number; at_risk_pct: number }> = [
        { priority: "urgent", first_response_min: urgentFr, resolution_min: urgentRes, at_risk_pct: atRiskPct },
        { priority: "high", first_response_min: highFr, resolution_min: highRes, at_risk_pct: atRiskPct },
        { priority: "normal", first_response_min: normalFr, resolution_min: normalRes, at_risk_pct: atRiskPct },
        { priority: "low", first_response_min: lowFr, resolution_min: lowRes, at_risk_pct: atRiskPct },
      ];
      await hdkApi.createSlaPolicy({
        name: polName.trim(),
        calendar_id: polCalId || undefined,
        pause_third_party: polPauseThirdParty,
        targets,
      });
      setPolName("");
      setNotice("SLA policy created (applies to new tickets only; running tickets preserve their frozen SLA snapshot).");
      await load();
    } catch (err) {
      setError(err instanceof HdkApiError ? err.message : "Unable to create SLA policy.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hdk-stack">
      <PageHero
        title="SLA Policies, Calendars & Live Compliance"
        subtitle="Configure business-hours calendars (Asia/Kolkata) with holidays and priority-based first-response/resolution targets. Live SLA states are calculated strictly by the backend; editing a policy never rewrites existing tickets or historical SLA outcomes."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <GlassCard
        title={`Live SLA Overview (${overview.length} active tickets)`}
        actions={
          <select className="hdk-select" style={{ width: 200 }} value={stateFilter} onChange={(e) => setStateFilter(e.target.value as typeof stateFilter)}>
            <option value="">All Active SLA States</option>
            <option value="at_risk">At Risk</option>
            <option value="breached">Breached</option>
            <option value="paused">Paused</option>
          </select>
        }
      >
        {overview.length > 0 ? (
          <div className="hdk-table-wrap">
            <table className="hdk-table">
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Subject</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>First Response SLA</th>
                  <th>Resolution SLA</th>
                  <th>Due (Resolution)</th>
                </tr>
              </thead>
              <tbody>
                {overview.map((row) => (
                  <tr key={row.id}>
                    <td className="hdk-mono hdk-tabular">
                      <Link href={`/admin/helpdesk/tickets/${row.id}`}>{row.ticket_no}</Link>
                    </td>
                    <td>{row.subject}</td>
                    <td>
                      <PriorityBadge priority={row.priority} />
                    </td>
                    <td>
                      <StatusPill status={row.status} />
                    </td>
                    <td>
                      <SlaBadge state={row.sla?.first_response} />
                    </td>
                    <td>
                      <SlaBadge state={row.sla?.resolution} />
                    </td>
                    <td className="hdk-tabular">{formatDateTime(row.sla?.res_due)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState message={loading ? "Loading SLA overview…" : "No active SLA tickets match this filter."} />
        )}
      </GlassCard>

      <div className="hdk-split">
        <GlassCard title={`SLA Policies (${policies.length})`}>
          {policies.length > 0 ? (
            <div className="hdk-stack">
              {policies.map((p) => (
                <div key={p.id} className="hdk-subpanel">
                  <div className="hdk-actions" style={{ justifyContent: "space-between" }}>
                    <strong>{p.name}</strong>
                    <StatusPill status={p.status} />
                  </div>
                  <div className="hdk-muted">
                    Pause on Awaiting 3rd Party: {p.pause_third_party ? "Yes" : "No"} · Calendar: {p.calendar_id ? formatShortId(p.calendar_id) : "Default / 24×7"}
                  </div>
                  {p.targets && p.targets.length > 0 ? (
                    <div className="hdk-table-wrap">
                      <table className="hdk-table">
                        <thead>
                          <tr>
                            <th>Priority</th>
                            <th>First Response</th>
                            <th>Resolution</th>
                            <th>At-Risk %</th>
                          </tr>
                        </thead>
                        <tbody>
                          {p.targets.map((t) => (
                            <tr key={t.priority}>
                              <td>
                                <PriorityBadge priority={t.priority} />
                              </td>
                              <td className="hdk-tabular">{formatMinutes(t.first_response_min)}</td>
                              <td className="hdk-tabular">{formatMinutes(t.resolution_min)}</td>
                              <td className="hdk-tabular">{t.at_risk_pct ?? 80}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <EmptyState message="No SLA policies configured." />
          )}

          {caps.canManageCatalogueAndSla ? (
            <form className="hdk-subpanel" style={{ marginTop: 14 }} onSubmit={handleCreatePolicy}>
              <h4 className="hdk-subtitle">Create SLA Policy</h4>
              <div className="hdk-form-grid">
                <input className="hdk-input" required placeholder="Policy Name" value={polName} onChange={(e) => setPolName(e.target.value)} />
                <select className="hdk-select" value={polCalId} onChange={(e) => setPolCalId(e.target.value)}>
                  <option value="">Default Calendar</option>
                  {calendars.filter((c) => c.status === "active").map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <label className="hdk-field">
                  At-Risk Threshold (%)
                  <input className="hdk-input" type="number" min={10} max={99} value={atRiskPct} onChange={(e) => setAtRiskPct(Number(e.target.value))} />
                </label>
                <label style={{ fontSize: 13, alignSelf: "center" }}>
                  <input type="checkbox" checked={polPauseThirdParty} onChange={(e) => setPolPauseThirdParty(e.target.checked)} /> Pause on Awaiting 3rd Party
                </label>
                <label className="hdk-field">
                  Urgent FR / Res (min)
                  <div className="hdk-actions">
                    <input className="hdk-input" type="number" min={1} value={urgentFr} onChange={(e) => setUrgentFr(Number(e.target.value))} />
                    <input className="hdk-input" type="number" min={1} value={urgentRes} onChange={(e) => setUrgentRes(Number(e.target.value))} />
                  </div>
                </label>
                <label className="hdk-field">
                  High FR / Res (min)
                  <div className="hdk-actions">
                    <input className="hdk-input" type="number" min={1} value={highFr} onChange={(e) => setHighFr(Number(e.target.value))} />
                    <input className="hdk-input" type="number" min={1} value={highRes} onChange={(e) => setHighRes(Number(e.target.value))} />
                  </div>
                </label>
                <label className="hdk-field">
                  Normal FR / Res (min)
                  <div className="hdk-actions">
                    <input className="hdk-input" type="number" min={1} value={normalFr} onChange={(e) => setNormalFr(Number(e.target.value))} />
                    <input className="hdk-input" type="number" min={1} value={normalRes} onChange={(e) => setNormalRes(Number(e.target.value))} />
                  </div>
                </label>
                <label className="hdk-field">
                  Low FR / Res (min)
                  <div className="hdk-actions">
                    <input className="hdk-input" type="number" min={1} value={lowFr} onChange={(e) => setLowFr(Number(e.target.value))} />
                    <input className="hdk-input" type="number" min={1} value={lowRes} onChange={(e) => setLowRes(Number(e.target.value))} />
                  </div>
                </label>
              </div>
              <button type="submit" className="hdk-btn hdk-btn-primary hdk-btn-sm" disabled={busy}>
                Save SLA Policy
              </button>
            </form>
          ) : null}
        </GlassCard>

        <GlassCard title={`Operating Calendars (${calendars.length}) — Asia/Kolkata`}>
          {calendars.length > 0 ? (
            <div className="hdk-table-wrap">
              <table className="hdk-table">
                <thead>
                  <tr>
                    <th>Calendar</th>
                    <th>Hours</th>
                    <th>Holidays</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {calendars.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.name}</strong>
                        {c.is_default ? <div className="hdk-muted">Default</div> : null}
                      </td>
                      <td className="hdk-tabular">
                        {formatClockMinute(c.start_min)} – {formatClockMinute(c.end_min)}
                      </td>
                      <td className="hdk-tabular">{c.holidays?.length ?? 0}</td>
                      <td>
                        <StatusPill status={c.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message="No operating calendars configured (falls back to 24×7)." />
          )}

          {caps.canManageCatalogueAndSla ? (
            <form className="hdk-subpanel" style={{ marginTop: 14 }} onSubmit={handleCreateCalendar}>
              <h4 className="hdk-subtitle">Create Operating Calendar</h4>
              <div className="hdk-form-grid">
                <input className="hdk-input" required placeholder="Calendar Name" value={calName} onChange={(e) => setCalName(e.target.value)} />
                <input className="hdk-input hdk-mono" placeholder="Campus UUID (optional)" value={calCampus} onChange={(e) => setCalCampus(e.target.value)} />
                <label className="hdk-field">
                  Start Minute (0–1439)
                  <input className="hdk-input" type="number" min={0} max={1439} value={calStartMin} onChange={(e) => setCalStartMin(Number(e.target.value))} />
                </label>
                <label className="hdk-field">
                  End Minute (1–1440)
                  <input className="hdk-input" type="number" min={1} max={1440} value={calEndMin} onChange={(e) => setCalEndMin(Number(e.target.value))} />
                </label>
                <label style={{ fontSize: 13 }}>
                  <input type="checkbox" checked={calDefault} onChange={(e) => setCalDefault(e.target.checked)} /> School Default Calendar
                </label>
              </div>
              <div className="hdk-actions">
                <input className="hdk-input" type="date" style={{ maxWidth: 170 }} value={calHolidayDay} onChange={(e) => setCalHolidayDay(e.target.value)} />
                <input className="hdk-input" placeholder="Holiday Label" value={calHolidayLabel} onChange={(e) => setCalHolidayLabel(e.target.value)} />
                <button
                  type="button"
                  className="hdk-btn hdk-btn-secondary hdk-btn-sm"
                  onClick={() => {
                    if (!calHolidayDay || calHolidayLabel.trim().length < 2) return;
                    setCalHolidays((prev) => [...prev, { day: calHolidayDay, label: calHolidayLabel.trim() }]);
                    setCalHolidayDay("");
                    setCalHolidayLabel("");
                  }}
                >
                  + Holiday ({calHolidays.length})
                </button>
              </div>
              <button type="submit" className="hdk-btn hdk-btn-primary hdk-btn-sm" disabled={busy}>
                Save Calendar
              </button>
            </form>
          ) : null}
        </GlassCard>
      </div>
    </div>
  );
}
