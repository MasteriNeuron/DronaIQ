"use client";

import { PersonSelect } from "@/components/admin/PersonSelect";
import Link from "next/link";
import { CampusSelect } from "@/components/admin/CampusSelect";
import { AssetSelect } from "@/components/admin/AssetSelect";
import { useCallback, useEffect, useState } from "react";
import {
  deriveItCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  IT_CONDITIONS,
  itApi,
  makeItIdempotencyKey,
  type ItAssignment,
  type ItCapabilities,
} from "../_lib/api";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "../_components/ItAssetsUI";

export default function AssignmentsTransfersPage() {
  const [caps, setCaps] = useState<ItCapabilities>(() => deriveItCapabilities([]));
  const [myList, setMyList] = useState<ItAssignment[]>([]);
  const [allList, setAllList] = useState<ItAssignment[]>([]);
  const [statusFilter, setStatusFilter] = useState<"active" | "returned" | "transferred" | "">("active");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Issue / Transfer mode
  const [mode, setMode] = useState<"assign" | "transfer">("assign");
  const [assetId, setAssetId] = useState("");
  const [kind, setKind] = useState<"staff" | "room" | "lab" | "student">("staff");
  const [targetId, setTargetId] = useState("");
  const [toCampusId, setToCampusId] = useState("");
  const [issueCondition, setIssueCondition] = useState("good");
  const [returnCondition, setReturnCondition] = useState("good");
  const [accessoriesText, setAccessoriesText] = useState("charger");
  const [reason, setReason] = useState("");
  const [overrideDamaged, setOverrideDamaged] = useState(false);

  // Return modal/inline state
  const [returnTargetId, setReturnTargetId] = useState<string | null>(null);
  const [retCond, setRetCond] = useState("good");
  const [retNote, setRetNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [duties, mine] = await Promise.all([
        itApi.myDuties().catch(() => []),
        itApi.myDevices().catch(() => []),
      ]);
      const derived = deriveItCapabilities(duties);
      setCaps(derived);
      setMyList(mine);

      if (derived.hasAnyDuty) {
        const list = await itApi
          .assignments({ status: statusFilter || undefined, limit: 100 })
          .catch(() => []);
        setAllList(list);
      } else {
        setAllList([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load assignments.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function handleAssignOrTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!assetId.trim() || !targetId.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const accessories = accessoriesText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const base: Record<string, unknown> = {
        kind,
        staff_id: kind === "staff" ? targetId.trim() : undefined,
        student_id: kind === "student" ? targetId.trim() : undefined,
        location_id: kind === "room" || kind === "lab" ? targetId.trim() : undefined,
        issue_condition: issueCondition,
        accessories: accessories.length > 0 ? accessories : undefined,
        reason: reason.trim() || undefined,
        override: overrideDamaged ? true : undefined,
        idempotency_key: makeItIdempotencyKey(mode === "assign" ? "itm-asg" : "itm-trf"),
      };

      if (mode === "assign") {
        await itApi.assign(assetId.trim(), base);
        setNotice("Device assigned. One active holder enforced; acknowledgement is now pending.");
      } else {
        await itApi.transfer(assetId.trim(), {
          ...base,
          reason: reason.trim(),
          to_campus_id: toCampusId.trim() || undefined,
          return_condition: returnCondition,
        });
        setNotice("Device transferred atomically to the new holder.");
      }
      setReason("");
      setOverrideDamaged(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Assignment action failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!returnTargetId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await itApi.returnDevice(returnTargetId, {
        return_condition: retCond,
        note: retNote.trim() || undefined,
      });
      setNotice("Device return verified and condition updated. Transition to Available when ready to re-issue.");
      setReturnTargetId(null);
      setRetNote("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Return failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAcknowledge(id: string, onBehalf: boolean) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await itApi.acknowledge(id, onBehalf);
      setNotice(`Receipt acknowledged (${formatLabel(res.how)}).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Acknowledgement failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="itm-stack">
      <PageHero
        title="Assignments & Transfers"
        subtitle="Enforce one active holder per device, track accessories and condition on issue/return, record holder acknowledgements, and execute atomic transfers."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      {caps.canAssignToRooms ? (
        <GlassCard
          title={mode === "assign" ? "Issue / Assign Device" : "Atomic Transfer"}
          actions={
            <div className="itm-actions">
              <button
                type="button"
                className={`itm-btn itm-btn-sm ${mode === "assign" ? "itm-btn-primary" : "itm-btn-secondary"}`}
                onClick={() => setMode("assign")}
              >
                Assign Available Device
              </button>
              {caps.canAssignToPeople ? (
                <button
                  type="button"
                  className={`itm-btn itm-btn-sm ${mode === "transfer" ? "itm-btn-gold" : "itm-btn-secondary"}`}
                  onClick={() => setMode("transfer")}
                >
                  Transfer Active Device
                </button>
              ) : null}
            </div>
          }
        >
          <form onSubmit={handleAssignOrTransfer} className="itm-form-grid">
            <div className="itm-field">
              <label className="itm-label" htmlFor="asg-asset">Device *</label>
              <AssetSelect id="asg-asset" className="itm-input" value={assetId} onChange={setAssetId} required />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="asg-kind">Recipient Kind *</label>
              <select
                id="asg-kind"
                className="itm-select"
                value={kind}
                onChange={(e) => setKind(e.target.value as "staff" | "room" | "lab" | "student")}
              >
                {caps.canAssignToPeople ? <option value="staff">Staff Member (M13)</option> : null}
                <option value="room">Classroom (M23 Room)</option>
                <option value="lab">Laboratory (M23 Room)</option>
                {caps.canAssignToPeople ? <option value="student">Student (Requires School Policy)</option> : null}
              </select>
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="asg-target">
                {kind === "staff"
                  ? "Staff member *"
                  : kind === "student"
                    ? "Student *"
                    : "M23 Location UUID *"}
              </label>
              {kind === "student" || kind === "staff" ? (
                <PersonSelect kind={kind} id="asg-target" className="itm-input" value={targetId} onChange={setTargetId} required />
              ) : (
                <input id="asg-target" className="itm-input" value={targetId} onChange={(e) => setTargetId(e.target.value)} required />
              )}
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="asg-cond">Issue Condition</label>
              <select id="asg-cond" className="itm-select" value={issueCondition} onChange={(e) => setIssueCondition(e.target.value)}>
                {IT_CONDITIONS.map((c) => <option key={c} value={c}>{formatLabel(c)}</option>)}
              </select>
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="asg-acc">Accessories (comma-separated)</label>
              <input id="asg-acc" className="itm-input" value={accessoriesText} onChange={(e) => setAccessoriesText(e.target.value)} placeholder="charger, sleeve, stylus" />
            </div>
            {mode === "transfer" ? (
              <>
                <div className="itm-field">
                  <label className="itm-label" htmlFor="trf-campus">Target Campus (Optional)</label>
                  <CampusSelect id="trf-campus" className="itm-input" value={toCampusId} onChange={setToCampusId} />
                </div>
                <div className="itm-field">
                  <label className="itm-label" htmlFor="trf-retcond">Previous Holder Return Condition</label>
                  <select id="trf-retcond" className="itm-select" value={returnCondition} onChange={(e) => setReturnCondition(e.target.value)}>
                    {IT_CONDITIONS.map((c) => <option key={c} value={c}>{formatLabel(c)}</option>)}
                  </select>
                </div>
              </>
            ) : null}
            <div className="itm-field">
              <label className="itm-label" htmlFor="asg-reason">
                Reason {mode === "transfer" || kind === "student" || overrideDamaged ? "*" : "(Optional)"}
              </label>
              <input
                id="asg-reason"
                className="itm-input"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required={mode === "transfer" || kind === "student" || overrideDamaged}
                placeholder="5+ chars (10+ chars for damaged override)"
              />
            </div>
            {caps.canCorrectAsset ? (
              <div className="itm-field justify-center">
                <label className="flex items-center gap-[0.45rem] text-[0.82rem]">
                  <input type="checkbox" checked={overrideDamaged} onChange={(e) => setOverrideDamaged(e.target.checked)} />
                  Admin override for faulty/damaged device
                </label>
              </div>
            ) : null}
            <div className="itm-field justify-end">
              <button type="submit" className="itm-btn itm-btn-primary" disabled={busy}>
                {busy ? "Processing..." : mode === "assign" ? "Issue Device" : "Execute Transfer"}
              </button>
            </div>
          </form>
        </GlassCard>
      ) : null}

      {returnTargetId ? (
        <GlassCard
          title="Verify Device Return & Condition"
          actions={
            <button type="button" className="itm-btn itm-btn-secondary itm-btn-sm" onClick={() => setReturnTargetId(null)}>
              Cancel
            </button>
          }
        >
          <form onSubmit={handleReturn} className="itm-form-grid">
            <div className="itm-field">
              <label className="itm-label" htmlFor="ret-cond">Return Condition *</label>
              <select id="ret-cond" className="itm-select" value={retCond} onChange={(e) => setRetCond(e.target.value)}>
                {IT_CONDITIONS.map((c) => <option key={c} value={c}>{formatLabel(c)}</option>)}
              </select>
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="ret-note">Inspection Note</label>
              <input id="ret-note" className="itm-input" value={retNote} onChange={(e) => setRetNote(e.target.value)} placeholder="e.g., Minor lid wear, charger returned" />
            </div>
            <div className="itm-field justify-end">
              <button type="submit" className="itm-btn itm-btn-gold" disabled={busy}>
                Confirm Return
              </button>
            </div>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard title="My Assigned Devices (Self-Service)">
        {myList.length === 0 ? (
          <EmptyState message="You currently have no devices assigned to you." />
        ) : (
          <div className="itm-table-wrap">
            <table className="itm-table">
              <thead>
                <tr>
                  <th>Device</th>
                  <th>Issue Condition</th>
                  <th>Accessories</th>
                  <th>Acknowledgement</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {myList.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <Link href={`/admin/it-assets/directory/${a.asset_id}`} className="font-semibold text-[var(--itm-navy)] underline">
                        {a.asset_tag ?? formatShortId(a.asset_id)}
                      </Link>
                    </td>
                    <td><StatusPill status={a.issue_condition ?? "good"} /></td>
                    <td>{(a.accessories ?? []).length > 0 ? (a.accessories ?? []).join(", ") : "—"}</td>
                    <td>
                      {a.acknowledged_at ? (
                        <StatusPill status="verified" />
                      ) : (
                        <span className="itm-pill itm-pill-warn">Acknowledgement Pending</span>
                      )}
                    </td>
                    <td>
                      {!a.acknowledged_at ? (
                        <button type="button" className="itm-btn itm-btn-gold itm-btn-sm" disabled={busy} onClick={() => void handleAcknowledge(a.id, false)}>
                          Acknowledge Receipt
                        </button>
                      ) : (
                        <span className="itm-muted text-[0.78rem]">{formatDateTime(a.acknowledged_at)}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {caps.hasAnyDuty ? (
        <GlassCard
          title="All Assignments"
          actions={
            <select
 className="itm-select w-[170px]"
 
 value={statusFilter}
 onChange={(e) => setStatusFilter(e.target.value as "active" | "returned" | "transferred" | "")}
            >
              <option value="active">Active</option>
              <option value="returned">Returned</option>
              <option value="transferred">Transferred</option>
              <option value="">All Statuses</option>
            </select>
          }
        >
          {loading ? (
            <EmptyState message="Loading assignment register..." />
          ) : allList.length === 0 ? (
            <EmptyState message="No assignments found for the selected filter." />
          ) : (
            <div className="itm-table-wrap">
              <table className="itm-table">
                <thead>
                  <tr>
                    <th>Asset</th>
                    <th>Kind & Holder</th>
                    <th>Status</th>
                    <th>Condition</th>
                    <th>Accessories</th>
                    <th>Acknowledgement</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {allList.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <Link href={`/admin/it-assets/directory/${a.asset_id}`} className="font-semibold text-[var(--itm-navy)] underline">
                          {a.asset_tag ?? formatShortId(a.asset_id)}
                        </Link>
                      </td>
                      <td>
                        <div>{formatLabel(a.kind)}</div>
                        <div className="itm-muted itm-tabular text-[0.78rem]">
                          {formatShortId(a.staff_id ?? a.location_id ?? a.student_id)}
                        </div>
                      </td>
                      <td><StatusPill status={a.status} /></td>
                      <td>
                        <StatusPill status={a.return_condition ?? a.issue_condition ?? "good"} />
                      </td>
                      <td>{(a.accessories ?? []).length > 0 ? (a.accessories ?? []).join(", ") : "—"}</td>
                      <td>
                        {a.acknowledged_at ? (
                          <span className="itm-pill itm-pill-success">{formatLabel(a.acknowledged_how ?? "verified")}</span>
                        ) : (
                          <span className="itm-pill itm-pill-warn">Pending</span>
                        )}
                      </td>
                      <td>
                        <div className="itm-actions">
                          {a.status === "active" && !a.acknowledged_at && caps.canAssignToRooms ? (
                            <button type="button" className="itm-btn itm-btn-secondary itm-btn-sm" disabled={busy} onClick={() => void handleAcknowledge(a.id, true)}>
                              Record Ack
                            </button>
                          ) : null}
                          {a.status === "active" && caps.canAssignToRooms ? (
                            <button type="button" className="itm-btn itm-btn-primary itm-btn-sm" disabled={busy} onClick={() => setReturnTargetId(a.id)}>
                              Return
                            </button>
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
      ) : null}
    </div>
  );
}
