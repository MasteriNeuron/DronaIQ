"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  deriveItCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  itApi,
  type ItCapabilities,
  type ItRoomDetail,
  type ItRoomSummary,
} from "../_lib/api";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "../_components/ItAssetsUI";

export default function ClassroomLabTechnologyPage() {
  const [caps, setCaps] = useState<ItCapabilities>(() => deriveItCapabilities([]));
  const [rooms, setRooms] = useState<ItRoomSummary[]>([]);
  const [selectedRoom, setSelectedRoom] = useState<ItRoomDetail | null>(null);
  const [kindFilter, setKindFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Room profile form
  const [locId, setLocId] = useState("");
  const [roomKind, setRoomKind] = useState<"classroom" | "smart_classroom" | "lab" | "other">("smart_classroom");
  const [configNote, setConfigNote] = useState("");
  const [netAssetId, setNetAssetId] = useState("");

  // 4-point Readiness form
  const [displayOk, setDisplayOk] = useState(true);
  const [audioOk, setAudioOk] = useState(true);
  const [networkOk, setNetworkOk] = useState(true);
  const [powerOk, setPowerOk] = useState(true);
  const [readyNote, setReadyNote] = useState("");

  // Relocate device between rooms
  const [relocAssetId, setRelocAssetId] = useState("");
  const [relocToLocId, setRelocToLocId] = useState("");
  const [relocReason, setRelocReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [duties, list] = await Promise.all([
        itApi.myDuties().catch(() => []),
        itApi.rooms({ kind: kindFilter || undefined }),
      ]);
      setCaps(deriveItCapabilities(duties));
      setRooms(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load classroom technology register.");
    } finally {
      setLoading(false);
    }
  }, [kindFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function openRoom(locationId: string) {
    setBusy(true);
    setError(null);
    try {
      const detail = await itApi.room(locationId);
      setSelectedRoom(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load room details.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveRoom(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await itApi.saveRoom({
        location_id: locId.trim(),
        kind: roomKind,
        config_note: configNote.trim() || undefined,
        network_asset_id: netAssetId.trim() || null,
      });
      setNotice("Classroom / lab technology profile saved against M23 room.");
      setConfigNote("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save room profile.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddReadiness(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedRoom) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await itApi.addReadiness(selectedRoom.location.id, {
        display_ok: displayOk,
        audio_ok: audioOk,
        network_ok: networkOk,
        power_ok: powerOk,
        note: readyNote.trim() || undefined,
      });
      setNotice(`Readiness check recorded (Server-derived status: ${res.ready ? "READY" : "NOT READY"}).`);
      setReadyNote("");
      await openRoom(selectedRoom.location.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record readiness check.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRelocate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await itApi.relocate(relocAssetId.trim(), {
        location_id: relocToLocId.trim(),
        reason: relocReason.trim(),
      });
      setNotice("Device relocated to target M23 room and logged in append-only relocation history.");
      setRelocAssetId("");
      setRelocReason("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Device relocation failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="itm-stack">
      <PageHero
        title="Classroom & Lab Technology"
        subtitle="Configure M23 classrooms, smart classrooms, and computer labs, inspect installed equipment, relocate unassigned devices, and run append-only 4-point readiness checks."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <div className="itm-two-col">
        {caps.canManageRooms ? (
          <GlassCard title="Configure M23 Room Tech Profile">
            <form onSubmit={handleSaveRoom} className="itm-stack">
              <div className="itm-form-grid">
                <div className="itm-field">
                  <label className="itm-label" htmlFor="rm-loc">M23 Room Location UUID *</label>
                  <input id="rm-loc" className="itm-input" value={locId} onChange={(e) => setLocId(e.target.value)} required />
                </div>
                <div className="itm-field">
                  <label className="itm-label" htmlFor="rm-kind">Room Kind *</label>
                  <select id="rm-kind" className="itm-select" value={roomKind} onChange={(e) => setRoomKind(e.target.value as "classroom" | "smart_classroom" | "lab" | "other")}>
                    <option value="smart_classroom">Smart Classroom</option>
                    <option value="classroom">Classroom</option>
                    <option value="lab">Computer / Science Lab</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>
              <div className="itm-field">
                <label className="itm-label" htmlFor="rm-net">Network Switch / Wi-Fi AP Asset UUID (Optional)</label>
                <input id="rm-net" className="itm-input" value={netAssetId} onChange={(e) => setNetAssetId(e.target.value)} placeholder="Must be a network_switch or wifi_ap at same campus" />
              </div>
              <div className="itm-field">
                <label className="itm-label" htmlFor="rm-note">Configuration Note</label>
                <input id="rm-note" className="itm-input" value={configNote} onChange={(e) => setConfigNote(e.target.value)} placeholder="e.g., 75-inch interactive panel on east wall" />
              </div>
              <button type="submit" className="itm-btn itm-btn-primary" disabled={busy}>
                Save Room Profile
              </button>
            </form>
          </GlassCard>
        ) : null}

        {caps.canManageRooms ? (
          <GlassCard title="Relocate Unassigned Device Between Rooms">
            <form onSubmit={handleRelocate} className="itm-stack">
              <div className="itm-field">
                <label className="itm-label" htmlFor="rl-asset">Asset UUID *</label>
                <input id="rl-asset" className="itm-input" value={relocAssetId} onChange={(e) => setRelocAssetId(e.target.value)} required />
              </div>
              <div className="itm-field">
                <label className="itm-label" htmlFor="rl-loc">Destination M23 Room UUID *</label>
                <input id="rl-loc" className="itm-input" value={relocToLocId} onChange={(e) => setRelocToLocId(e.target.value)} required />
              </div>
              <div className="itm-field">
                <label className="itm-label" htmlFor="rl-reason">Relocation Reason *</label>
                <input id="rl-reason" className="itm-input" value={relocReason} onChange={(e) => setRelocReason(e.target.value)} required placeholder="e.g., Swapped projector with Physics Lab" />
              </div>
              <button type="submit" className="itm-btn itm-btn-secondary" disabled={busy}>
                Relocate Device
              </button>
            </form>
          </GlassCard>
        ) : null}
      </div>

      <GlassCard
        title="Classroom & Lab Register"
        actions={
          <select className="itm-select" style={{ width: 190 }} value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
            <option value="">All Room Kinds</option>
            <option value="smart_classroom">Smart Classroom</option>
            <option value="classroom">Classroom</option>
            <option value="lab">Lab</option>
            <option value="other">Other</option>
          </select>
        }
      >
        {loading ? (
          <EmptyState message="Loading classroom register..." />
        ) : rooms.length === 0 ? (
          <EmptyState message="No classrooms or labs configured yet for your campus scope." />
        ) : (
          <div className="itm-table-wrap">
            <table className="itm-table">
              <thead>
                <tr>
                  <th>Room / M23 Location</th>
                  <th>Kind</th>
                  <th>Config Note</th>
                  <th>Readiness</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {rooms.map((r) => (
                  <tr key={r.location_id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{r.location_name ?? formatShortId(r.location_id)}</div>
                      {r.location_code ? <div className="itm-muted" style={{ fontSize: "0.78rem" }}>{r.location_code}</div> : null}
                    </td>
                    <td>{formatLabel(r.kind)}</td>
                    <td>{r.config_note ?? "—"}</td>
                    <td>
                      {r.ready === true ? (
                        <StatusPill status="ready" />
                      ) : r.ready === false ? (
                        <StatusPill status="unavailable" />
                      ) : (
                        <StatusPill status="unknown" />
                      )}
                    </td>
                    <td>
                      <button type="button" className="itm-btn itm-btn-gold itm-btn-sm" disabled={busy} onClick={() => void openRoom(r.location_id)}>
                        Inspect & Check Readiness
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {selectedRoom ? (
        <GlassCard
          title={`Room Detail — ${selectedRoom.location.name ?? formatShortId(selectedRoom.location.id)}`}
          actions={
            <button type="button" className="itm-btn itm-btn-secondary itm-btn-sm" onClick={() => setSelectedRoom(null)}>
              Close
            </button>
          }
        >
          <div className="itm-two-col">
            <div className="itm-stack">
              <h3 style={{ margin: 0, fontSize: "0.95rem" }}>Latest 4-Point Readiness</h3>
              {selectedRoom.readiness ? (
                <div className="itm-kv-grid">
                  <div className="itm-kv-item">
                    <div className="itm-kv-label">Overall</div>
                    <div className="itm-kv-val">
                      <StatusPill status={selectedRoom.readiness.ready ? "ready" : "unavailable"} />
                    </div>
                  </div>
                  <div className="itm-kv-item">
                    <div className="itm-kv-label">Checks</div>
                    <div className="itm-kv-val" style={{ fontSize: "0.8rem" }}>
                      Display: {selectedRoom.readiness.display_ok ? "OK" : "Fail"} · Audio: {selectedRoom.readiness.audio_ok ? "OK" : "Fail"} · Net: {selectedRoom.readiness.network_ok ? "OK" : "Fail"} · Power: {selectedRoom.readiness.power_ok ? "OK" : "Fail"}
                    </div>
                  </div>
                  <div className="itm-kv-item">
                    <div className="itm-kv-label">Checked At</div>
                    <div className="itm-kv-val itm-tabular">{formatDateTime(selectedRoom.readiness.created_at)}</div>
                  </div>
                </div>
              ) : (
                <EmptyState message="No readiness check recorded yet for this room." />
              )}

              {caps.canCheckReadiness ? (
                <form onSubmit={handleAddReadiness} className="itm-stack" style={{ marginTop: "0.5rem" }}>
                  <div className="itm-actions">
                    <label style={{ fontSize: "0.84rem", display: "flex", gap: "0.35rem" }}>
                      <input type="checkbox" checked={displayOk} onChange={(e) => setDisplayOk(e.target.checked)} /> Display OK
                    </label>
                    <label style={{ fontSize: "0.84rem", display: "flex", gap: "0.35rem" }}>
                      <input type="checkbox" checked={audioOk} onChange={(e) => setAudioOk(e.target.checked)} /> Audio OK
                    </label>
                    <label style={{ fontSize: "0.84rem", display: "flex", gap: "0.35rem" }}>
                      <input type="checkbox" checked={networkOk} onChange={(e) => setNetworkOk(e.target.checked)} /> Network OK
                    </label>
                    <label style={{ fontSize: "0.84rem", display: "flex", gap: "0.35rem" }}>
                      <input type="checkbox" checked={powerOk} onChange={(e) => setPowerOk(e.target.checked)} /> Power OK
                    </label>
                  </div>
                  <input className="itm-input" value={readyNote} onChange={(e) => setReadyNote(e.target.value)} placeholder="Optional readiness note (e.g., Speaker hum)" />
                  <button type="submit" className="itm-btn itm-btn-primary" disabled={busy}>
                    Record Readiness Check
                  </button>
                </form>
              ) : null}
            </div>

            <div className="itm-stack">
              <h3 style={{ margin: 0, fontSize: "0.95rem" }}>Installed Devices ({selectedRoom.devices.length})</h3>
              {selectedRoom.devices.length === 0 ? (
                <EmptyState message="No IT devices currently assigned or located in this room." />
              ) : (
                <div className="itm-table-wrap">
                  <table className="itm-table">
                    <thead>
                      <tr>
                        <th>Tag</th>
                        <th>Name</th>
                        <th>Lifecycle</th>
                        <th>Ops</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedRoom.devices.map((d) => (
                        <tr key={d.id}>
                          <td>
                            <Link href={`/admin/it-assets/directory/${d.id}`} style={{ fontWeight: 600, color: "var(--itm-navy)", textDecoration: "underline" }}>
                              {d.asset_tag}
                            </Link>
                          </td>
                          <td>{d.name}</td>
                          <td><StatusPill status={d.lifecycle} /></td>
                          <td><StatusPill status={d.op_status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </GlassCard>
      ) : null}
    </div>
  );
}
