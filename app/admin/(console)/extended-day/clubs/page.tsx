"use client";

import { useCallback, useEffect, useState } from "react";
import { extApi, formatLabel, type ExtClubItem, type ExtClubLink, type ExtProgramme } from "../_lib/api";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "../_components/ExtDayUI";

export default function ClubsIntegrationPage() {
  const [clubs, setClubs] = useState<ExtClubItem[]>([]);
  const [links, setLinks] = useState<ExtClubLink[]>([]);
  const [programmes, setProgrammes] = useState<ExtProgramme[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [clubId, setClubId] = useState("");
  const [programmeId, setProgrammeId] = useState("");
  const [recurrenceRule, setRecurrenceRule] = useState("");
  const [leadInstructorId, setLeadInstructorId] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [clubData, progData] = await Promise.all([extApi.listClubLinks(), extApi.listProgrammes()]);
      setClubs(clubData.clubs);
      setLinks(clubData.links);
      setProgrammes(progData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load M24 club links");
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

  async function handleLink(e: React.FormEvent) {
    e.preventDefault();
    if (!clubId || !programmeId) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await extApi.saveClubLink({
        club_id: clubId,
        programme_id: programmeId,
        recurrence_rule: recurrenceRule.trim() || null,
        lead_instructor_user_id: leadInstructorId.trim() || null,
      });
      setNotice("Operational club link created. M24 club definition remains owned by Module 24.");
      setRecurrenceRule("");
      setLeadInstructorId("");
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to link M24 club");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <PageHero
        title="M24 Clubs Operational Integration"
        subtitle="Connect existing Module 24 school clubs to Module 35 extended-day programmes for after-school sessions, supervision, attendance, and pickup handovers—without duplicating M24 club ownership."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <GlassCard title="Link Existing M24 Club to Extended-Day Programme">
        <form onSubmit={handleLink} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="ext-form-grid">
            <div className="ext-field">
              <label htmlFor="club-sel">Existing M24 Club</label>
              <select id="club-sel" className="ext-select" value={clubId} onChange={(e) => setClubId(e.target.value)} required>
                <option value="">Select M24 club…</option>
                {clubs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({formatLabel(c.category)})
                  </option>
                ))}
              </select>
            </div>
            <div className="ext-field">
              <label htmlFor="club-prog">M35 Extended-Day Programme</label>
              <select id="club-prog" className="ext-select" value={programmeId} onChange={(e) => setProgrammeId(e.target.value)} required>
                <option value="">Select programme…</option>
                {programmes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="ext-field">
              <label htmlFor="club-rec">Recurrence Rule</label>
              <input id="club-rec" className="ext-input" value={recurrenceRule} onChange={(e) => setRecurrenceRule(e.target.value)} placeholder="e.g. Tue/Thu 15:30–17:00" />
            </div>
            <div className="ext-field">
              <label htmlFor="club-lead">Lead Instructor User UUID (optional)</label>
              <input id="club-lead" className="ext-input" value={leadInstructorId} onChange={(e) => setLeadInstructorId(e.target.value)} placeholder="Staff user UUID" />
            </div>
          </div>
          <div className="ext-actions">
            <button type="submit" className="ext-btn ext-btn-primary" disabled={saving || !clubId || !programmeId}>
              {saving ? "Linking…" : "Create Operational Club Link"}
            </button>
          </div>
        </form>
      </GlassCard>

      <div className="ext-grid-2">
        <GlassCard title={`Active Operational Links (${links.length})`}>
          {links.length === 0 ? (
            <EmptyState message={loading ? "Loading links…" : "No M24 clubs are linked to extended-day programmes yet."} />
          ) : (
            <div className="ext-table-wrap">
              <table className="ext-table">
                <thead>
                  <tr>
                    <th>M24 Club</th>
                    <th>M35 Programme</th>
                    <th>Recurrence</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {links.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <strong>{l.club_name}</strong>
                        <div style={{ fontSize: 11.5, color: "var(--ext-muted)" }}>{formatLabel(l.club_category)}</div>
                      </td>
                      <td>{l.programme_title}</td>
                      <td>{l.recurrence_rule ?? "—"}</td>
                      <td><StatusPill status={l.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>

        <GlassCard title={`Available M24 School Clubs (${clubs.length})`}>
          {clubs.length === 0 ? (
            <EmptyState message={loading ? "Loading M24 clubs…" : "No active clubs found in Module 24."} />
          ) : (
            <div className="ext-table-wrap">
              <table className="ext-table">
                <thead>
                  <tr>
                    <th>Club Name</th>
                    <th>Category</th>
                    <th>M24 Max Members</th>
                  </tr>
                </thead>
                <tbody>
                  {clubs.map((c) => (
                    <tr key={c.id}>
                      <td><strong>{c.name}</strong></td>
                      <td>{formatLabel(c.category)}</td>
                      <td className="ext-tabular">{c.max_members ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
