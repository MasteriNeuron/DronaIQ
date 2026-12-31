"use client";

import { RecordSelect } from "@/components/admin/RecordSelect";
import Link from "next/link";
import { PersonSelect } from "@/components/admin/PersonSelect";
import { CampusSelect } from "@/components/admin/CampusSelect";
import { AssetSelect } from "@/components/admin/AssetSelect";
import { useCallback, useEffect, useState } from "react";
import {
  deriveItCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  itApi,
  makeItIdempotencyKey,
  type ItCapabilities,
  type ItTicket,
} from "../_lib/api";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "../_components/ItAssetsUI";

export default function RepairsServiceHistoryPage() {
  const [caps, setCaps] = useState<ItCapabilities>(() => deriveItCapabilities([]));
  const [tickets, setTickets] = useState<ItTicket[]>([]);
  const [tags, setTags] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<ItTicket | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [mineOnly, setMineOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  // Show a device by its tag. The ticket carries only the device id, so look the tags up once (falls back to the short id).
  useEffect(() => {
    let live = true;
    fetch("/api/v1/it-assets/assets?limit=200", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : []))
      .then((body: unknown) => {
        const list = Array.isArray(body) ? body : [];
        if (live) setTags(Object.fromEntries((list as { id: string; asset_tag?: string }[]).filter((a) => a.asset_tag).map((a) => [a.id, a.asset_tag as string])));
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create ticket form
  const [kind, setKind] = useState<"fault" | "support_request" | "repair">("fault");
  const [priority, setPriority] = useState<"low" | "normal" | "high" | "urgent">("normal");
  const [assetId, setAssetId] = useState("");
  const [campusId, setCampusId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [facReqId, setFacReqId] = useState("");

  // Selected ticket workflow fields
  const [techUserId, setTechUserId] = useState("");
  const [progStatus, setProgStatus] = useState<"diagnosing" | "awaiting_vendor" | "repaired">("diagnosing");
  const [diagnosis, setDiagnosis] = useState("");
  const [resolution, setResolution] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [vendorRef, setVendorRef] = useState("");
  const [replaceRec, setReplaceRec] = useState(false);
  const [verifyRating, setVerifyRating] = useState("5");
  const [verifyNote, setVerifyNote] = useState("");
  const [closeNote, setCloseNote] = useState("");
  const [noteBody, setNoteBody] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [duties, list] = await Promise.all([
        itApi.myDuties().catch(() => []),
        itApi.tickets({
          status: statusFilter || undefined,
          mine: mineOnly ? "true" : undefined,
          limit: 100,
        }),
      ]);
      setCaps(deriveItCapabilities(duties));
      setTickets(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load IT service tickets.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, mineOnly]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function openTicket(id: string) {
    setBusy(true);
    setError(null);
    try {
      const detail = await itApi.ticket(id);
      setSelected(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load ticket details.");
    } finally {
      setBusy(false);
    }
  }

  async function runTicketAction(fn: () => Promise<unknown>, msg: string, refreshId?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(msg);
      if (refreshId) await openTicket(refreshId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ticket update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (kind !== "support_request" && !assetId.trim()) {
      setError("A device UUID is required for fault and repair tickets (optional only for support requests).");
      return;
    }
    await runTicketAction(async () => {
      const created = await itApi.createTicket({
        kind,
        priority,
        asset_id: assetId.trim() || null,
        campus_id: campusId.trim() || undefined,
        title: title.trim(),
        description: description.trim() || undefined,
        facilities_request_id: facReqId.trim() || undefined,
        idempotency_key: makeItIdempotencyKey("itm-tk"),
      });
      setTitle("");
      setDescription("");
      setSelected(created);
    }, "Service ticket created and IT managers notified (in-app notice queued).");
  }

  return (
    <div className="itm-stack">
      <PageHero
        title="Repairs & Service History"
        subtitle="Track device faults, technician assignments, vendor RMAs, and downtime. Diagnosis moves the device to Under Repair; a different person must verify the repair before it returns to service."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <GlassCard title="Raise Fault / Support / Repair Ticket">
        <form onSubmit={handleCreate} className="itm-form-grid">
          <div className="itm-field">
            <label className="itm-label" htmlFor="tk-kind">Ticket Kind *</label>
            <select id="tk-kind" className="itm-select" value={kind} onChange={(e) => setKind(e.target.value as "fault" | "support_request" | "repair")}>
              <option value="fault">Device Fault</option>
              <option value="repair">Repair Request</option>
              <option value="support_request">General Support Request (Device Optional)</option>
            </select>
          </div>
          <div className="itm-field">
            <label className="itm-label" htmlFor="tk-pri">Priority</label>
            <select id="tk-pri" className="itm-select" value={priority} onChange={(e) => setPriority(e.target.value as "low" | "normal" | "high" | "urgent")}>
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>
          <div className="itm-field">
            <label className="itm-label" htmlFor="tk-asset">Device {kind === "support_request" ? "(Optional)" : "*"}</label>
            <AssetSelect id="tk-asset" className="itm-input" value={assetId} onChange={setAssetId} required={kind !== "support_request"} />
          </div>
          <div className="itm-field">
            <label className="itm-label" htmlFor="tk-campus">Campus (Optional)</label>
            <CampusSelect id="tk-campus" className="itm-input" value={campusId} onChange={setCampusId} />
          </div>
          <div className="itm-field">
            <label className="itm-label" htmlFor="tk-title">Summary Title *</label>
            <input id="tk-title" className="itm-input" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="e.g., Projector display flickering" />
          </div>
          <div className="itm-field">
            <label className="itm-label" htmlFor="tk-fac">M23 Facilities Request UUID (Optional)</label>
            <input id="tk-fac" className="itm-input" value={facReqId} onChange={(e) => setFacReqId(e.target.value)} placeholder="Link without duplicating M23" />
          </div>
          <div className="itm-field col-span-full">
            <label className="itm-label" htmlFor="tk-desc">Description (Never enter passwords or credentials)</label>
            <input id="tk-desc" className="itm-input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Observed issue symptoms" />
          </div>
          <div className="itm-field justify-end">
            <button type="submit" className="itm-btn itm-btn-primary" disabled={busy}>
              {busy ? "Submitting..." : "Create Ticket"}
            </button>
          </div>
        </form>
      </GlassCard>

      <GlassCard
        title={`Service Queue (${tickets.length})`}
        actions={
          <div className="itm-actions">
            <label className="flex items-center gap-[0.35rem] text-[0.82rem]">
              <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} />
              My Tickets Only
            </label>
            <select className="itm-select w-[170px]" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="open">Open</option>
              <option value="assigned">Assigned</option>
              <option value="diagnosing">Diagnosing</option>
              <option value="awaiting_vendor">Awaiting Vendor</option>
              <option value="repaired">Repaired (Needs Verify)</option>
              <option value="verified">Verified</option>
              <option value="closed">Closed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        }
      >
        {loading ? (
          <EmptyState message="Loading service desk tickets..." />
        ) : tickets.length === 0 ? (
          <EmptyState message="No tickets match the current filter." />
        ) : (
          <div className="itm-table-wrap">
            <table className="itm-table">
              <thead>
                <tr>
                  <th>Ticket #</th>
                  <th>Title & Kind</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Device</th>
                  <th>Created</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((t) => (
                  <tr key={t.id}>
                    <td className="itm-tabular font-bold">{t.ticket_no}</td>
                    <td>
                      <div className="font-semibold">{t.title}</div>
                      <div className="itm-muted text-[0.78rem]">{formatLabel(t.kind)}</div>
                    </td>
                    <td><StatusPill status={t.priority} /></td>
                    <td><StatusPill status={t.status} /></td>
                    <td>
                      {t.asset_id ? (
                        <Link href={`/admin/it-assets/directory/${t.asset_id}`} className="text-[var(--itm-navy)] underline">
                          {tags[t.asset_id] ?? formatShortId(t.asset_id)}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="itm-tabular text-[0.8rem]">{formatDateTime(t.created_at)}</td>
                    <td>
                      <button type="button" className="itm-btn itm-btn-gold itm-btn-sm" disabled={busy} onClick={() => void openTicket(t.id)}>
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {selected ? (
        <GlassCard
          title={`${selected.ticket_no} — ${selected.title}`}
          actions={
            <button type="button" className="itm-btn itm-btn-secondary itm-btn-sm" onClick={() => setSelected(null)}>
              Close Panel
            </button>
          }
        >
          <div className="itm-kv-grid mb-4">
            <div className="itm-kv-item">
              <div className="itm-kv-label">Status</div>
              <div className="itm-kv-val"><StatusPill status={selected.status} /></div>
            </div>
            <div className="itm-kv-item">
              <div className="itm-kv-label">Technician</div>
              <div className="itm-kv-val itm-tabular">{formatShortId(selected.technician_user_id)}</div>
            </div>
            <div className="itm-kv-item">
              <div className="itm-kv-label">Vendor / RMA</div>
              <div className="itm-kv-val">{selected.vendor_ref ?? formatShortId(selected.vendor_id)}</div>
            </div>
            <div className="itm-kv-item">
              <div className="itm-kv-label">Downtime Window</div>
              <div className="itm-kv-val itm-tabular text-[0.8rem]">
                {selected.downtime_from ? formatDateTime(selected.downtime_from) : "—"} → {selected.downtime_to ? formatDateTime(selected.downtime_to) : "Open"}
              </div>
            </div>
          </div>

          <div className="itm-two-col">
            <div className="itm-stack">
              {caps.canManageTickets && ["open", "assigned"].includes(selected.status) ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runTicketAction(
                      () => itApi.assignTicket(selected.id, techUserId.trim()),
                      "Technician assigned to ticket.",
                      selected.id,
                    );
                  }}
                  className="itm-form-grid"
                >
                  <div className="itm-field">
                    <label className="itm-label" htmlFor="asg-tech">Assign technician</label>
                    <PersonSelect kind="staff" idField="user" id="asg-tech" className="itm-input" value={techUserId} onChange={setTechUserId} required />
                  </div>
                  <div className="itm-field justify-end">
                    <button type="submit" className="itm-btn itm-btn-secondary" disabled={busy}>
                      Assign Technician
                    </button>
                  </div>
                </form>
              ) : null}

              {caps.canWorkTickets && ["assigned", "diagnosing", "awaiting_vendor"].includes(selected.status) ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runTicketAction(
                      () =>
                        itApi.progressTicket(selected.id, {
                          status: progStatus,
                          diagnosis: diagnosis.trim() || undefined,
                          resolution: resolution.trim() || undefined,
                          vendor_id: vendorId.trim() || undefined,
                          vendor_ref: vendorRef.trim() || undefined,
                          replace_recommended: replaceRec || undefined,
                          expected_version: selected.version,
                        }),
                      `Ticket updated to ${formatLabel(progStatus)}.`,
                      selected.id,
                    );
                  }}
                  className="itm-stack"
                >
                  <div className="itm-form-grid">
                    <div className="itm-field">
                      <label className="itm-label" htmlFor="pg-st">Progress State</label>
                      <select id="pg-st" className="itm-select" value={progStatus} onChange={(e) => setProgStatus(e.target.value as "diagnosing" | "awaiting_vendor" | "repaired")}>
                        <option value="diagnosing">Diagnosing (Starts Downtime)</option>
                        <option value="awaiting_vendor">Awaiting Vendor / RMA</option>
                        <option value="repaired">Repaired (Ready for Verification)</option>
                      </select>
                    </div>
                    <div className="itm-field">
                      <label className="itm-label" htmlFor="pg-vref">Vendor RMA Reference</label>
                      <input id="pg-vref" className="itm-input" value={vendorRef} onChange={(e) => setVendorRef(e.target.value)} placeholder="e.g., RMA-4471" />
                    </div>
                  </div>
                  <div className="itm-field">
                    <label className="itm-label" htmlFor="pg-vid">Vendor (Optional)</label>
                    <RecordSelect kind="vendor" id="pg-vid" className="itm-input" value={vendorId} onChange={setVendorId} />
                  </div>
                  <div className="itm-field">
                    <label className="itm-label" htmlFor="pg-diag">Diagnosis</label>
                    <input id="pg-diag" className="itm-input" value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />
                  </div>
                  <div className="itm-field">
                    <label className="itm-label" htmlFor="pg-res">Resolution</label>
                    <input id="pg-res" className="itm-input" value={resolution} onChange={(e) => setResolution(e.target.value)} />
                  </div>
                  <label className="flex items-center gap-[0.4rem] text-[0.82rem]">
                    <input type="checkbox" checked={replaceRec} onChange={(e) => setReplaceRec(e.target.checked)} />
                    Recommend device replacement
                  </label>
                  <button type="submit" className="itm-btn itm-btn-primary" disabled={busy}>
                    Save Technician Progress
                  </button>
                </form>
              ) : null}

              {caps.canVerifyRepairs && selected.status === "repaired" ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runTicketAction(
                      () =>
                        itApi.verifyTicket(selected.id, {
                          vendor_rating: selected.vendor_id ? Number(verifyRating) : undefined,
                          vendor_note: verifyNote.trim() || undefined,
                        }),
                      "Repair verified by independent reviewer; downtime closed and device returned to service.",
                      selected.id,
                    );
                  }}
                  className="itm-stack"
                >
                  <Banner kind="info" message="Maker-checker rule: the technician who performed the repair cannot verify it." />
                  {selected.vendor_id ? (
                    <div className="itm-form-grid">
                      <div className="itm-field">
                        <label className="itm-label" htmlFor="vr-rate">Vendor Rating (1–5)</label>
                        <input id="vr-rate" type="number" min="1" max="5" className="itm-input" value={verifyRating} onChange={(e) => setVerifyRating(e.target.value)} />
                      </div>
                      <div className="itm-field">
                        <label className="itm-label" htmlFor="vr-note">Vendor Feedback</label>
                        <input id="vr-note" className="itm-input" value={verifyNote} onChange={(e) => setVerifyNote(e.target.value)} />
                      </div>
                    </div>
                  ) : null}
                  <button type="submit" className="itm-btn itm-btn-gold" disabled={busy}>
                    Verify Repair (Independent Sign-Off)
                  </button>
                </form>
              ) : null}

              {!["closed", "cancelled"].includes(selected.status) ? (
                <div className="itm-stack">
                  <input className="itm-input" value={closeNote} onChange={(e) => setCloseNote(e.target.value)} placeholder="Closure or cancellation reason (3+ chars required to cancel)" />
                  <div className="itm-actions">
                    {caps.canManageTickets ? (
                      <button
                        type="button"
                        className="itm-btn itm-btn-primary itm-btn-sm"
                        disabled={busy}
                        onClick={() =>
                          void runTicketAction(
                            () => itApi.closeTicket(selected.id, { cancel: false, note: closeNote.trim() || undefined }),
                            "Ticket closed.",
                            selected.id,
                          )
                        }
                      >
                        Close Ticket
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="itm-btn itm-btn-danger itm-btn-sm"
                      disabled={busy}
                      onClick={() =>
                        void runTicketAction(
                          () => itApi.closeTicket(selected.id, { cancel: true, note: closeNote.trim() }),
                          "Ticket cancelled.",
                          selected.id,
                        )
                      }
                    >
                      Cancel Ticket
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="itm-stack">
              <h3 className="m-0 text-[0.95rem]">Ticket Notes & Timeline</h3>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runTicketAction(
                    async () => {
                      await itApi.noteTicket(selected.id, noteBody.trim());
                      setNoteBody("");
                    },
                    "Note added.",
                    selected.id,
                  );
                }}
                className="itm-actions"
              >
                <input className="itm-input" value={noteBody} onChange={(e) => setNoteBody(e.target.value)} required placeholder="Add update note..." />
                <button type="submit" className="itm-btn itm-btn-secondary" disabled={busy}>
                  Post
                </button>
              </form>
              {(selected.events ?? []).length === 0 ? (
                <EmptyState message="No events recorded yet." />
              ) : (
                (selected.events ?? []).map((ev, i) => (
                  <div key={ev.id ?? i} className="itm-kv-item">
                    <div className="flex justify-between text-[0.8rem]">
                      <strong>{formatLabel(ev.kind ?? "event")}</strong>
                      <span className="itm-muted itm-tabular">{formatDateTime(ev.created_at)}</span>
                    </div>
                    {ev.body || ev.note ? (
                      <div className="mt-[0.2rem] text-[0.82rem]">{ev.body ?? ev.note}</div>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </div>
        </GlassCard>
      ) : null}
    </div>
  );
}
