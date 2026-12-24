"use client";

import { useCallback, useEffect, useState } from "react";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "../_components/HelpdeskUI";
import {
  HDK_DUTY_ROLES,
  HdkApiError,
  deriveHdkCapabilities,
  formatLabel,
  formatShortId,
  hdkApi,
  type HdkDuty,
  type HdkDutyRole,
  type HdkMyDuties,
  type HdkQueue,
  type HdkTeam,
} from "../_lib/api";

export default function TeamsAndQueuesPage() {
  const [me, setMe] = useState<HdkMyDuties | null>(null);
  const [teams, setTeams] = useState<HdkTeam[]>([]);
  const [queues, setQueues] = useState<HdkQueue[]>([]);
  const [duties, setDuties] = useState<HdkDuty[]>([]);

  // Team create
  const [teamName, setTeamName] = useState("");
  const [teamDept, setTeamDept] = useState("");
  const [teamCampus, setTeamCampus] = useState("");

  // Team member assignment (M13 staff user UUID)
  const [memberTeamId, setMemberTeamId] = useState("");
  const [memberUserId, setMemberUserId] = useState("");
  const [memberRole, setMemberRole] = useState<"lead" | "member">("member");

  // Queue create
  const [queueName, setQueueName] = useState("");
  const [queueTeamId, setQueueTeamId] = useState("");
  const [queueCampus, setQueueCampus] = useState("");
  const [queueMode, setQueueMode] = useState<"manual" | "least_loaded">("manual");
  const [queueCap, setQueueCap] = useState("");

  // Duty assign
  const [dutyUserId, setDutyUserId] = useState("");
  const [dutyRole, setDutyRole] = useState<HdkDutyRole>("agent");
  const [dutyCampus, setDutyCampus] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myRes, tRes, qRes, dRes] = await Promise.all([
        hdkApi.myDuties(),
        hdkApi.teams().catch(() => []),
        hdkApi.queues().catch(() => []),
        hdkApi.duties().catch(() => []),
      ]);
      setMe(myRes);
      setTeams(tRes);
      setQueues(qRes);
      setDuties(dRes);
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Failed to load teams and queues.");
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

  const caps = deriveHdkCapabilities(me);
  const teamMap = new Map(teams.map((t) => [t.id, t.name]));
  const isAvailable = me?.teams.some((t) => t.available) ?? false;

  async function runOp(msg: string, fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(msg);
      await load();
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hdk-stack">
      <PageHero
        title="Teams, Queues & Helpdesk Duties"
        subtitle="Configure support teams using existing M13 staff identities (no duplicate employee directory), manage campus queues and least-loaded caps, toggle agent availability, and administer explicit M38 helpdesk duties."
        actions={
          me && me.teams.length > 0 ? (
            <button
              type="button"
              className={`hdk-btn ${isAvailable ? "hdk-btn-gold" : "hdk-btn-primary"}`}
              disabled={busy}
              onClick={() => void runOp(`Availability set to ${!isAvailable ? "Available" : "Unavailable"}.`, () => hdkApi.setAvailability(!isAvailable))}
            >
              My Status: {isAvailable ? "Available (Click to Pause)" : "Unavailable (Click to Resume)"}
            </button>
          ) : null
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <div className="hdk-split">
        <GlassCard title={`Support Teams (${teams.length})`}>
          {teams.length > 0 ? (
            <div className="hdk-table-wrap">
              <table className="hdk-table">
                <thead>
                  <tr>
                    <th>Team</th>
                    <th>Department</th>
                    <th>Campus</th>
                    <th>Members</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {teams.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <strong>{t.name}</strong>
                      </td>
                      <td>{t.department ?? "—"}</td>
                      <td className="hdk-mono">{t.campus_id ? formatShortId(t.campus_id) : "School-wide"}</td>
                      <td className="hdk-tabular">{t.members?.length ?? 0}</td>
                      <td>
                        <StatusPill status={t.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message={loading ? "Loading teams…" : "No teams in your scope."} />
          )}

          {caps.canManageTeamsAndQueues ? (
            <div className="hdk-stack" style={{ marginTop: 14 }}>
              <form
                className="hdk-subpanel"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runOp("Support team created.", async () => {
                    await hdkApi.createTeam({
                      name: teamName.trim(),
                      department: teamDept.trim() || undefined,
                      campus_id: teamCampus.trim() || undefined,
                    });
                    setTeamName("");
                    setTeamDept("");
                    setTeamCampus("");
                  });
                }}
              >
                <h4 className="hdk-subtitle">Create Team</h4>
                <div className="hdk-form-grid">
                  <input className="hdk-input" required placeholder="Team Name" value={teamName} onChange={(e) => setTeamName(e.target.value)} />
                  <input className="hdk-input" placeholder="Department" value={teamDept} onChange={(e) => setTeamDept(e.target.value)} />
                  <input className="hdk-input hdk-mono" placeholder="Campus UUID (optional)" value={teamCampus} onChange={(e) => setTeamCampus(e.target.value)} />
                </div>
                <button type="submit" className="hdk-btn hdk-btn-primary hdk-btn-sm" disabled={busy}>
                  Create Team
                </button>
              </form>

              <form
                className="hdk-subpanel"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!memberTeamId || !memberUserId.trim()) return;
                  void runOp("Updated team member.", async () => {
                    await hdkApi.setTeamMember(memberTeamId, { user_id: memberUserId.trim(), role: memberRole });
                    setMemberUserId("");
                  });
                }}
              >
                <h4 className="hdk-subtitle">Add / Update Team Member (M13 Staff UUID)</h4>
                <div className="hdk-form-grid">
                  <select className="hdk-select" required value={memberTeamId} onChange={(e) => setMemberTeamId(e.target.value)}>
                    <option value="">Select Team *</option>
                    {teams.filter((t) => t.status === "active").map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  <input className="hdk-input hdk-mono" required placeholder="M13 Staff User UUID" value={memberUserId} onChange={(e) => setMemberUserId(e.target.value)} />
                  <select className="hdk-select" value={memberRole} onChange={(e) => setMemberRole(e.target.value as "lead" | "member")}>
                    <option value="member">Member</option>
                    <option value="lead">Team Lead</option>
                  </select>
                </div>
                <div className="hdk-actions">
                  <button type="submit" className="hdk-btn hdk-btn-secondary hdk-btn-sm" disabled={busy}>
                    Save Member
                  </button>
                  <button
                    type="button"
                    className="hdk-btn hdk-btn-danger hdk-btn-sm"
                    disabled={busy || !memberTeamId || !memberUserId.trim()}
                    onClick={() =>
                      void runOp("Removed team member.", async () => {
                        await hdkApi.setTeamMember(memberTeamId, { user_id: memberUserId.trim(), remove: true });
                        setMemberUserId("");
                      })
                    }
                  >
                    Remove Member
                  </button>
                </div>
              </form>
            </div>
          ) : null}
        </GlassCard>

        <GlassCard title={`Queues (${queues.length})`}>
          {queues.length > 0 ? (
            <div className="hdk-table-wrap">
              <table className="hdk-table">
                <thead>
                  <tr>
                    <th>Queue</th>
                    <th>Team</th>
                    <th>Mode</th>
                    <th>Cap / Agent</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {queues.map((q) => (
                    <tr key={q.id}>
                      <td>
                        <strong>{q.name}</strong>
                      </td>
                      <td>{teamMap.get(q.team_id) ?? formatShortId(q.team_id)}</td>
                      <td>{formatLabel(q.assign_mode)}</td>
                      <td className="hdk-tabular">{q.max_open_per_agent ?? "Unlimited"}</td>
                      <td>
                        <StatusPill status={q.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message={loading ? "Loading queues…" : "No queues configured."} />
          )}

          {caps.canManageTeamsAndQueues ? (
            <form
              className="hdk-subpanel"
              style={{ marginTop: 14 }}
              onSubmit={(e) => {
                e.preventDefault();
                void runOp("Queue created.", async () => {
                  await hdkApi.createQueue({
                    name: queueName.trim(),
                    team_id: queueTeamId,
                    campus_id: queueCampus.trim() || undefined,
                    assign_mode: queueMode,
                    max_open_per_agent: queueCap ? Number(queueCap) : undefined,
                  });
                  setQueueName("");
                  setQueueCap("");
                });
              }}
            >
              <h4 className="hdk-subtitle">Create Queue</h4>
              <div className="hdk-form-grid">
                <input className="hdk-input" required placeholder="Queue Name" value={queueName} onChange={(e) => setQueueName(e.target.value)} />
                <select className="hdk-select" required value={queueTeamId} onChange={(e) => setQueueTeamId(e.target.value)}>
                  <option value="">Owning Team *</option>
                  {teams.filter((t) => t.status === "active").map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <input className="hdk-input hdk-mono" placeholder="Campus UUID (optional)" value={queueCampus} onChange={(e) => setQueueCampus(e.target.value)} />
                <select className="hdk-select" value={queueMode} onChange={(e) => setQueueMode(e.target.value as "manual" | "least_loaded")}>
                  <option value="manual">Manual Assignment</option>
                  <option value="least_loaded">Least Loaded</option>
                </select>
                <input className="hdk-input" type="number" min={1} max={500} placeholder="Max Open / Agent" value={queueCap} onChange={(e) => setQueueCap(e.target.value)} />
              </div>
              <button type="submit" className="hdk-btn hdk-btn-primary hdk-btn-sm" disabled={busy}>
                Create Queue
              </button>
            </form>
          ) : null}
        </GlassCard>
      </div>

      <GlassCard title={`Helpdesk Duties (${duties.length}) — Zero Implicit Access`}>
        <p className="hdk-muted" style={{ marginTop: 0 }}>
          Only a Principal or Super Admin can assign or revoke M38 helpdesk duties. Self-grant of privileged duties (helpdesk_admin, service_manager, campus_manager, document_reviewer) is refused and audited by the backend.
        </p>
        <form
          className="hdk-form-grid"
          style={{ marginBottom: 14 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!dutyUserId.trim()) return;
            void runOp(`Assigned ${formatLabel(dutyRole)} duty.`, async () => {
              await hdkApi.assignDuty({
                user_id: dutyUserId.trim(),
                role: dutyRole,
                campus_id: dutyCampus.trim() || undefined,
              });
              setDutyUserId("");
              setDutyCampus("");
            });
          }}
        >
          <input className="hdk-input hdk-mono" required placeholder="M13 Staff User UUID" value={dutyUserId} onChange={(e) => setDutyUserId(e.target.value)} />
          <select className="hdk-select" value={dutyRole} onChange={(e) => setDutyRole(e.target.value as HdkDutyRole)}>
            {HDK_DUTY_ROLES.map((r) => (
              <option key={r} value={r}>
                {formatLabel(r)}
              </option>
            ))}
          </select>
          <input className="hdk-input hdk-mono" placeholder="Campus UUID (blank=school-wide)" value={dutyCampus} onChange={(e) => setDutyCampus(e.target.value)} />
          <button type="submit" className="hdk-btn hdk-btn-primary hdk-btn-sm" disabled={busy}>
            Assign Duty
          </button>
        </form>

        {duties.length > 0 ? (
          <div className="hdk-table-wrap">
            <table className="hdk-table">
              <thead>
                <tr>
                  <th>Staff User</th>
                  <th>Duty Role</th>
                  <th>Campus Scope</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {duties.map((d, i) => (
                  <tr key={d.id ?? i}>
                    <td className="hdk-mono">{formatShortId(d.user_id)}</td>
                    <td>
                      <strong>{formatLabel(d.role)}</strong>
                    </td>
                    <td className="hdk-mono">{d.campus_id ? formatShortId(d.campus_id) : "School-wide"}</td>
                    <td>
                      <StatusPill status={d.status ?? "active"} />
                    </td>
                    <td>
                      {d.id && d.status !== "ended" ? (
                        <button
                          type="button"
                          className="hdk-btn hdk-btn-danger hdk-btn-sm"
                          disabled={busy}
                          onClick={() => void runOp("Ended helpdesk duty.", () => hdkApi.endDuty(d.id!))}
                        >
                          Revoke
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState message="Duty list is visible to Principal/Super Admin, Helpdesk Admin, and Auditor." />
        )}
      </GlassCard>
    </div>
  );
}
