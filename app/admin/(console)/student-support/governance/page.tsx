"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  DUTY_ROLES,
  formatDateTime,
  formatLabel,
  m34SupportApi,
  M34ApiError,
  shortId,
  type DutyRecord,
  type DutyRole,
  type MyDuty,
  type SpOption,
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

export default function SupportGovernancePage() {
  const [myDuties, setMyDuties] = useState<MyDuty[]>([]);
  const [allDuties, setAllDuties] = useState<DutyRecord[]>([]);
  const [dutiesForbidden, setDutiesForbidden] = useState(false);
  const [needOpts, setNeedOpts] = useState<SpOption[]>([]);
  const [accOpts, setAccOpts] = useState<SpOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Duty assignment form
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState<DutyRole>("support_coordinator");
  const [campusId, setCampusId] = useState("");

  // Option form
  const [optKind, setOptKind] = useState<"need_category" | "accommodation_category">("need_category");
  const [optCode, setOptCode] = useState("");
  const [optName, setOptName] = useState("");
  const [optRank, setOptRank] = useState(10);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [me, needs, accs] = await Promise.all([
        m34SupportApi.myDuties(),
        m34SupportApi.listOptions("need_category").catch(() => []),
        m34SupportApi.listOptions("accommodation_category").catch(() => []),
      ]);
      setMyDuties(me);
      setNeedOpts(needs);
      setAccOpts(accs);
      try {
        const list = await m34SupportApi.listDuties();
        setAllDuties(list);
        setDutiesForbidden(false);
      } catch (e) {
        if (e instanceof M34ApiError && e.status === 403) {
          setDutiesForbidden(true);
        }
      }
    } catch (e) {
      setError(e instanceof M34ApiError ? e.message : "Failed to load governance settings.");
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function assignDuty(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await m34SupportApi.assignDuty({
        user_id: userId.trim(),
        role,
        campus_id: campusId.trim() || null,
      });
      setNotice(`Duty ${formatLabel(role)} assigned.`);
      setUserId("");
      setCampusId("");
      await load();
    } catch (err) {
      setError(
        err instanceof M34ApiError && err.status === 403
          ? "Not permitted. Principals cannot grant themselves safeguarding duties (audited as security.self_grant)."
          : err instanceof M34ApiError
            ? err.message
            : "Duty assignment failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function endDuty(id: string) {
    setBusy(true);
    setError(null);
    try {
      await m34SupportApi.endDuty(id);
      setNotice("Duty ended.");
      await load();
    } catch (err) {
      setError(err instanceof M34ApiError ? err.message : "Unable to end duty.");
    } finally {
      setBusy(false);
    }
  }

  async function saveOption(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await m34SupportApi.saveOption({
        kind: optKind,
        code: optCode.trim().toLowerCase(),
        name: optName.trim(),
        rank: Number(optRank),
        active: true,
      });
      setNotice(`Saved ${formatLabel(optKind)} option "${optName.trim()}".`);
      setOptCode("");
      setOptName("");
      await load();
    } catch (err) {
      setError(err instanceof M34ApiError ? err.message : "Unable to save option.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sup-stack">
      <SupportHero
        title="M34 Duties & School-Configured Categories"
        subtitle="Explicit duty-based access control (zero implicit access for principals, admins, or teachers) and school-configured support need & accommodation categories."
      />

      <DutyChipBar duties={myDuties} />
      <ErrorBanner message={error} />
      <NoticeBanner message={notice} />

      <div className="sup-banner sup-banner-gold">
        <strong>Mandatory Self-Grant Prohibition:</strong> Only a principal or super admin may assign or end M34 duties for active school staff. A principal <strong>cannot</strong> grant themselves any safeguarding duty — the database refuses self-grants and records a <code className="sup-mono">security.self_grant</code> audit event.
      </div>

      <GlassCard title="Assign Explicit M34 Duty (Principal / Super Admin Only)">
        {dutiesForbidden ? (
          <EmptyState message="Duty management is restricted to principals and super admins." />
        ) : (
          <div className="sup-stack">
            <form onSubmit={(e) => void assignDuty(e)} className="sup-form-grid">
              <div className="sup-field">
                <label className="sup-label">Active Staff User UUID *</label>
                <input required className="sup-input" value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="Staff UUID" />
              </div>
              <div className="sup-field">
                <label className="sup-label">M34 Duty Role</label>
                <select className="sup-select" value={role} onChange={(e) => setRole(e.target.value as DutyRole)}>
                  {DUTY_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {formatLabel(r)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sup-field">
                <label className="sup-label">Campus UUID (blank = school-wide)</label>
                <input className="sup-input" value={campusId} onChange={(e) => setCampusId(e.target.value)} placeholder="Optional campus UUID" />
              </div>
              <div className="sup-field" style={{ justifyContent: "flex-end" }}>
                <button type="submit" className="sup-btn sup-btn-primary" disabled={busy}>
                  Grant Duty
                </button>
              </div>
            </form>

            {allDuties.length === 0 ? (
              <EmptyState message="No M34 duties assigned yet." />
            ) : (
              <div className="sup-table-wrap">
                <table className="sup-table">
                  <thead>
                    <tr>
                      <th>Staff User</th>
                      <th>Duty</th>
                      <th>Scope</th>
                      <th>Status</th>
                      <th>Granted</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allDuties.map((d) => (
                      <tr key={d.id}>
                        <td className="sup-mono">{shortId(d.user_id)}</td>
                        <td>{formatLabel(d.role)}</td>
                        <td>{d.campus_id ? `Campus ${shortId(d.campus_id)}` : "School-wide"}</td>
                        <td>
                          <StatusBadge status={d.status} />
                        </td>
                        <td className="sup-tabular">{formatDateTime(d.created_at)}</td>
                        <td>
                          {d.status === "active" ? (
                            <button type="button" className="sup-btn sup-btn-outline sup-btn-sm" disabled={busy} onClick={() => void endDuty(d.id)}>
                              End Duty
                            </button>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </GlassCard>

      <GlassCard title="School-Configured Support Categories" subtitle="Configurable non-clinical need categories and accommodation categories.">
        <form onSubmit={(e) => void saveOption(e)} className="sup-form-grid" style={{ marginBottom: "1rem" }}>
          <div className="sup-field">
            <label className="sup-label">Option Kind</label>
            <select
              className="sup-select"
              value={optKind}
              onChange={(e) => setOptKind(e.target.value as "need_category" | "accommodation_category")}
            >
              <option value="need_category">Support Need Category</option>
              <option value="accommodation_category">Accommodation Category</option>
            </select>
          </div>
          <div className="sup-field">
            <label className="sup-label">Code (lowercase slug) *</label>
            <input required className="sup-input" value={optCode} onChange={(e) => setOptCode(e.target.value)} placeholder="reading_support" />
          </div>
          <div className="sup-field">
            <label className="sup-label">Display Name *</label>
            <input required className="sup-input" value={optName} onChange={(e) => setOptName(e.target.value)} placeholder="Reading Fluency Support" />
          </div>
          <div className="sup-field">
            <label className="sup-label">Sort Rank (0–100)</label>
            <input type="number" min={0} max={100} className="sup-input" value={optRank} onChange={(e) => setOptRank(Number(e.target.value))} />
          </div>
          <div className="sup-field" style={{ justifyContent: "flex-end" }}>
            <button type="submit" className="sup-btn sup-btn-gold" disabled={busy}>
              Save Category
            </button>
          </div>
        </form>

        <div className="sup-grid-2">
          <div>
            <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.9rem" }}>Need Categories ({needOpts.length})</h3>
            {needOpts.length === 0 ? (
              <EmptyState message="No need categories configured." />
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                {needOpts.map((o) => (
                  <span key={o.id} className="sup-badge sup-badge-navy">
                    {o.name} ({o.code})
                  </span>
                ))}
              </div>
            )}
          </div>
          <div>
            <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.9rem" }}>Accommodation Categories ({accOpts.length})</h3>
            {accOpts.length === 0 ? (
              <EmptyState message="No accommodation categories configured." />
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                {accOpts.map((o) => (
                  <span key={o.id} className="sup-badge sup-badge-gold">
                    {o.name} ({o.code})
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </GlassCard>
    </div>
  );
}
