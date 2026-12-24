"use client";

import { useCallback, useEffect, useState } from "react";
import { extApi, formatLabel, type ExtDuty, type ExtProgramme, type ExtStaffAssignment } from "../_lib/api";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "../_components/ExtDayUI";

export default function StaffSupervisionPage() {
  const [assignments, setAssignments] = useState<ExtStaffAssignment[]>([]);
  const [duties, setDuties] = useState<ExtDuty[]>([]);
  const [programmes, setProgrammes] = useState<ExtProgramme[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [progId, setProgId] = useState("");
  const [staffUserId, setStaffUserId] = useState("");
  const [role, setRole] = useState("instructor");
  const [availabilityNote, setAvailabilityNote] = useState("");

  const [dutyUserId, setDutyUserId] = useState("");
  const [dutyRole, setDutyRole] = useState("coordinator");
  const [dutyCampusId, setDutyCampusId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, p] = await Promise.all([extApi.listStaff(), extApi.listProgrammes()]);
      setAssignments(s);
      setProgrammes(p);
      try {
        const d = await extApi.listDuties();
        setDuties(d);
      } catch {
        setDuties([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load staff assignments");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function handleAssignStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!progId || !staffUserId.trim()) return;
    setError(null);
    setNotice(null);
    try {
      await extApi.assignStaff({
        programme_id: progId,
        staff_user_id: staffUserId.trim(),
        role,
        is_substitute: role === "substitute",
        availability_note: availabilityNote.trim() || null,
      });
      setNotice("Staff member assigned to programme supervision roster.");
      setStaffUserId("");
      setAvailabilityNote("");
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Staff assignment failed");
    }
  }

  async function handleEndStaff(id: string) {
    setError(null);
    try {
      await extApi.endStaff(id);
      setNotice("Staff assignment ended.");
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to end assignment");
    }
  }

  async function handleAssignDuty(e: React.FormEvent) {
    e.preventDefault();
    if (!dutyUserId.trim()) return;
    setError(null);
    setNotice(null);
    try {
      await extApi.assignDuty({
        user_id: dutyUserId.trim(),
        role: dutyRole,
        campus_id: dutyCampusId.trim() || null,
      });
      setNotice("M35 duty granted.");
      setDutyUserId("");
      setDutyCampusId("");
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Duty grant failed (Principal / Super Admin only)");
    }
  }

  async function handleEndDuty(id: string) {
    setError(null);
    try {
      await extApi.endDuty(id);
      setNotice("M35 duty ended.");
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to end duty");
    }
  }

  return (
    <div>
      <PageHero
        title="Staff, Instructors & Supervision Duties"
        subtitle="Assign instructors, supervisors, and substitutes to extended-day programmes to satisfy supervision ratios, and manage school-level M35 duty roles."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <div className="ext-grid-2">
        <GlassCard title="Assign Programme Instructor / Supervisor">
          <form onSubmit={handleAssignStaff} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="ext-field">
              <label htmlFor="st-prog">Programme</label>
              <select id="st-prog" className="ext-select" value={progId} onChange={(e) => setProgId(e.target.value)} required>
                <option value="">Select programme…</option>
                {programmes.map((p) => (
                  <option key={p.id} value={p.id}>{p.code} — {p.title}</option>
                ))}
              </select>
            </div>
            <div className="ext-field">
              <label htmlFor="st-uid">Staff User UUID</label>
              <input id="st-uid" className="ext-input" value={staffUserId} onChange={(e) => setStaffUserId(e.target.value)} required placeholder="Active staff user UUID" />
            </div>
            <div className="ext-field">
              <label htmlFor="st-role">Supervision Role</label>
              <select id="st-role" className="ext-select" value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="instructor">Instructor</option>
                <option value="supervisor">Supervisor</option>
                <option value="coordinator">Coordinator</option>
                <option value="substitute">Substitute</option>
              </select>
            </div>
            <div className="ext-field">
              <label htmlFor="st-note">Availability / Coverage Note</label>
              <input id="st-note" className="ext-input" value={availabilityNote} onChange={(e) => setAvailabilityNote(e.target.value)} placeholder="e.g. Mon–Thu 15:30–17:30" />
            </div>
            <div className="ext-actions">
              <button type="submit" className="ext-btn ext-btn-primary">Assign Staff</button>
            </div>
          </form>
        </GlassCard>

        <GlassCard title="Grant M35 Operational Duty (Principal / Super Admin)">
          <form onSubmit={handleAssignDuty} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="ext-field">
              <label htmlFor="dt-uid">Staff User UUID</label>
              <input id="dt-uid" className="ext-input" value={dutyUserId} onChange={(e) => setDutyUserId(e.target.value)} required placeholder="Active staff user UUID" />
            </div>
            <div className="ext-field">
              <label htmlFor="dt-role">M35 Duty Role</label>
              <select id="dt-role" className="ext-select" value={dutyRole} onChange={(e) => setDutyRole(e.target.value)}>
                <option value="coordinator">Coordinator</option>
                <option value="programme_manager">Programme Manager</option>
                <option value="instructor">Instructor</option>
                <option value="supervisor">Supervisor</option>
                <option value="finance_viewer">Finance Viewer</option>
              </select>
            </div>
            <div className="ext-field">
              <label htmlFor="dt-campus">Campus UUID (blank = all campuses)</label>
              <input id="dt-campus" className="ext-input" value={dutyCampusId} onChange={(e) => setDutyCampusId(e.target.value)} placeholder="Optional campus scope UUID" />
            </div>
            <div className="ext-actions">
              <button type="submit" className="ext-btn ext-btn-gold">Grant M35 Duty</button>
            </div>
          </form>
        </GlassCard>
      </div>

      <GlassCard title={`Active Staff Assignments (${assignments.length})`}>
        {assignments.length === 0 ? (
          <EmptyState message={loading ? "Loading staff roster…" : "No staff assigned to programmes yet."} />
        ) : (
          <div className="ext-table-wrap">
            <table className="ext-table">
              <thead>
                <tr>
                  <th>Staff User</th>
                  <th>Role</th>
                  <th>Availability</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((a) => (
                  <tr key={a.id}>
                    <td className="ext-tabular">{a.staff_user_id}</td>
                    <td>{formatLabel(a.role)}{a.is_substitute ? " (Sub)" : ""}</td>
                    <td>{a.availability_note ?? "—"}</td>
                    <td><StatusPill status={a.status} /></td>
                    <td>
                      {a.status === "active" ? (
                        <button type="button" className="ext-btn ext-btn-secondary ext-btn-sm" onClick={() => void handleEndStaff(a.id)}>
                          End Assignment
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {duties.length > 0 ? (
        <GlassCard title={`Active M35 Duties (${duties.length})`}>
          <div className="ext-table-wrap">
            <table className="ext-table">
              <thead>
                <tr>
                  <th>User UUID</th>
                  <th>Duty Role</th>
                  <th>Campus Scope</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {duties.map((d) => (
                  <tr key={d.id}>
                    <td className="ext-tabular">{d.user_id}</td>
                    <td><StatusPill status={d.role} /></td>
                    <td className="ext-tabular">{d.campus_id ?? "School-wide"}</td>
                    <td>
                      <button type="button" className="ext-btn ext-btn-danger ext-btn-sm" onClick={() => void handleEndDuty(d.id)}>
                        Revoke Duty
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </GlassCard>
      ) : null}
    </div>
  );
}
