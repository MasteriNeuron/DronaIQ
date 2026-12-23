"use client";

import { useCallback, useEffect, useState } from "react";
import { Award, Plus, RefreshCw, Shield, Trophy, Users } from "lucide-react";
import {
  CLUB_CATEGORIES,
  HOUSE_ROLES,
  eventsApi,
  isUuid,
  type ClubCategory,
  type HousePointRow,
  type HouseRole,
  type HouseStanding,
  type SchoolClub,
  type SchoolHouse,
} from "../_lib/api";
import {
  EvBadge,
  EvBanner,
  EvEmptyState,
  EvErrorNotice,
  categoryTone,
  formatEvDateTime,
} from "../_components/EventsUI";

type ActivitiesTab = "clubs" | "houses" | "points";

export default function ActivitiesConsole() {
  const [tab, setTab] = useState<ActivitiesTab>("clubs");
  const [clubs, setClubs] = useState<SchoolClub[]>([]);
  const [houses, setHouses] = useState<SchoolHouse[]>([]);
  const [standings, setStandings] = useState<HouseStanding[]>([]);
  const [points, setPoints] = useState<HousePointRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [clubCategoryFilter, setClubCategoryFilter] = useState("");
  const [sessionFilter, setSessionFilter] = useState("");

  // Create Club
  const [clubName, setClubName] = useState("");
  const [clubCat, setClubCat] = useState<ClubCategory>("stem");
  const [clubAdvisor, setClubAdvisor] = useState("");
  const [clubMax, setClubMax] = useState("");

  // Create House
  const [houseName, setHouseName] = useState("");
  const [houseColor, setHouseColor] = useState("#10243D");
  const [houseMotto, setHouseMotto] = useState("");
  const [houseMaster, setHouseMaster] = useState("");

  // Assign House Member
  const [memHouseId, setMemHouseId] = useState("");
  const [memSessionId, setMemSessionId] = useState("");
  const [memStudentId, setMemStudentId] = useState("");
  const [memRole, setMemRole] = useState<HouseRole>("member");

  // Award House Points
  const [ptSessionId, setPtSessionId] = useState("");
  const [ptHouseId, setPtHouseId] = useState("");
  const [ptStudentId, setPtStudentId] = useState("");
  const [ptEventId, setPtEventId] = useState("");
  const [ptValue, setPtValue] = useState("10");
  const [ptReason, setPtReason] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cRes, hRes, lRes, pRes] = await Promise.all([
        eventsApi.clubs.list({ category: clubCategoryFilter || undefined }),
        eventsApi.houses.list(),
        eventsApi.houses.leaderboard({ academic_session_id: sessionFilter.trim() || undefined }),
        eventsApi.houses.points({ academic_session_id: sessionFilter.trim() || undefined }),
      ]);
      setClubs(cRes.items ?? []);
      setHouses(hRes.items ?? []);
      setStandings(lRes.standings ?? []);
      setPoints(pRes.items ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [clubCategoryFilter, sessionFilter]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const [cRes, hRes, lRes, pRes] = await Promise.all([
          eventsApi.clubs.list().catch(() => ({ items: [] as SchoolClub[] })),
          eventsApi.houses.list().catch(() => ({ items: [] as SchoolHouse[] })),
          eventsApi.houses.leaderboard().catch(() => ({ standings: [] as HouseStanding[] })),
          eventsApi.houses.points().catch(() => ({ items: [] as HousePointRow[] })),
        ]);
        if (!active) return;
        setClubs(cRes.items ?? []);
        setHouses(hRes.items ?? []);
        setStandings(lRes.standings ?? []);
        setPoints(pRes.items ?? []);
      } catch (err) {
        if (active) setError(err);
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, []);

  const handleCreateClub = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        name: clubName.trim(),
        category: clubCat,
        is_active: true,
      };
      if (clubAdvisor.trim() && isUuid(clubAdvisor)) body.faculty_advisor_staff_id = clubAdvisor.trim();
      if (clubMax.trim()) body.max_members = Number(clubMax);

      await eventsApi.clubs.create(body);
      setNotice(`Club "${clubName.trim()}" created.`);
      setClubName("");
      setClubAdvisor("");
      setClubMax("");
      await loadAll();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateHouse = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        name: houseName.trim(),
        color_hex: houseColor.trim(),
      };
      if (houseMotto.trim()) body.motto = houseMotto.trim();
      if (houseMaster.trim() && isUuid(houseMaster)) body.house_master_staff_id = houseMaster.trim();

      await eventsApi.houses.create(body);
      setNotice(`House "${houseName.trim()}" created.`);
      setHouseName("");
      setHouseMotto("");
      setHouseMaster("");
      await loadAll();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUuid(memHouseId) || !isUuid(memSessionId) || !isUuid(memStudentId)) {
      setError(new Error("Select a house and enter valid Academic Session and Student UUIDs."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await eventsApi.houses.assignMember(memHouseId, {
        academic_session_id: memSessionId.trim(),
        student_id: memStudentId.trim(),
        role: memRole,
      });
      setNotice(`Student assigned as ${memRole.replace(/_/g, " ")}.`);
      setMemStudentId("");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAwardPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUuid(ptSessionId) || !isUuid(ptHouseId)) {
      setError(new Error("Select a house and enter a valid Academic Session UUID."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        academic_session_id: ptSessionId.trim(),
        house_id: ptHouseId,
        points: Number(ptValue),
        reason: ptReason.trim(),
      };
      if (ptStudentId.trim() && isUuid(ptStudentId)) body.student_id = ptStudentId.trim();
      if (ptEventId.trim() && isUuid(ptEventId)) body.event_id = ptEventId.trim();

      await eventsApi.houses.awardPoints(body);
      setNotice("House points recorded and leaderboard updated.");
      setPtReason("");
      setPtStudentId("");
      setPtEventId("");
      await loadAll();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <section className="ev-hero">
        <div className="ev-hero-top">
          <div>
            <span className="ev-eyebrow">
              <Trophy size={13} aria-hidden />
              Co-Curricular Clubs &amp; House System
            </span>
            <h1 className="ev-hero-title ev-display">Clubs, Houses &amp; Leaderboard</h1>
            <p className="ev-hero-subtitle">
              Manage school clubs, faculty advisors, student house memberships, captaincy roles, and live house points
              standings across academic sessions.
            </p>
          </div>
          <div className="ev-hero-actions">
            <button type="button" className="ev-btn ev-btn-ghost" onClick={() => void loadAll()}>
              <RefreshCw size={15} aria-hidden />
              Refresh
            </button>
          </div>
        </div>
      </section>

      <div className="ev-tabs" role="tablist" aria-label="Activities sections">
        <button type="button" className="ev-tab" data-active={tab === "clubs"} onClick={() => setTab("clubs")}>
          <Users size={15} aria-hidden />
          Clubs ({clubs.length})
        </button>
        <button type="button" className="ev-tab" data-active={tab === "houses"} onClick={() => setTab("houses")}>
          <Shield size={15} aria-hidden />
          Houses &amp; Leaderboard ({houses.length})
        </button>
        <button type="button" className="ev-tab" data-active={tab === "points"} onClick={() => setTab("points")}>
          <Award size={15} aria-hidden />
          House Points Ledger ({points.length})
        </button>
      </div>

      {notice ? <EvBanner tone="success">{notice}</EvBanner> : null}
      <EvErrorNotice error={error} onRetry={() => void loadAll()} />

      {tab === "clubs" ? (
        <div className="ev-grid-2">
          <section className="ev-card">
            <div className="ev-card-header">
              <div>
                <h2 className="ev-card-title ev-display">School Clubs</h2>
                <p className="ev-card-desc">Active co-curricular programmes and member caps.</p>
              </div>
              <select
                className="ev-select"
                style={{ width: "auto" }}
                aria-label="Filter clubs by category"
                value={clubCategoryFilter}
                onChange={(e) => setClubCategoryFilter(e.target.value)}
              >
                <option value="">All categories</option>
                {CLUB_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            {loading ? (
              <div className="ev-skeleton" style={{ height: 160 }} />
            ) : clubs.length === 0 ? (
              <EvEmptyState title="No clubs registered" description="Create a STEM, arts, sports, debate, or music club." />
            ) : (
              <div className="ev-table-wrap">
                <table className="ev-table">
                  <thead>
                    <tr>
                      <th>Club</th>
                      <th>Category</th>
                      <th>Max Members</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clubs.map((c) => (
                      <tr key={c.id}>
                        <td style={{ fontWeight: 700, color: "var(--ev-navy)" }}>{c.name}</td>
                        <td>
                          <EvBadge tone={categoryTone(c.category)}>{c.category}</EvBadge>
                        </td>
                        <td className="ev-tabular">{c.max_members ?? "Unlimited"}</td>
                        <td>
                          <EvBadge tone={c.is_active ? "teal" : "neutral"}>{c.is_active ? "active" : "inactive"}</EvBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="ev-card">
            <div className="ev-card-header">
              <div>
                <h2 className="ev-card-title ev-display">
                  <Plus size={16} aria-hidden />
                  Create Club
                </h2>
              </div>
            </div>
            <form onSubmit={(e) => void handleCreateClub(e)} className="ev-form-grid">
              <div className="ev-field ev-field-full">
                <label className="ev-label" htmlFor="cl-name">
                  Club Name *
                </label>
                <input id="cl-name" className="ev-input" required placeholder="Robotics & AI Society" value={clubName} onChange={(e) => setClubName(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cl-cat">
                  Category
                </label>
                <select id="cl-cat" className="ev-select" value={clubCat} onChange={(e) => setClubCat(e.target.value as ClubCategory)}>
                  {CLUB_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="cl-max">
                  Max Members
                </label>
                <input id="cl-max" type="number" min={1} max={1000} className="ev-input" placeholder="40" value={clubMax} onChange={(e) => setClubMax(e.target.value)} />
              </div>
              <div className="ev-field ev-field-full">
                <label className="ev-label" htmlFor="cl-adv">
                  Faculty Advisor Staff UUID (optional)
                </label>
                <input id="cl-adv" className="ev-input" placeholder="Staff UUID" value={clubAdvisor} onChange={(e) => setClubAdvisor(e.target.value)} />
              </div>
              <div className="ev-field ev-field-full">
                <button type="submit" className="ev-btn ev-btn-primary" disabled={submitting}>
                  Save Club
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {tab === "houses" ? (
        <div className="ev-grid-2">
          <section className="ev-card">
            <div className="ev-card-header">
              <div>
                <h2 className="ev-card-title ev-display">House Leaderboard</h2>
                <p className="ev-card-desc">Live competition standings ranked by net house points.</p>
              </div>
              <div style={{ display: "flex", gap: "0.4rem" }}>
                <input
                  className="ev-input"
                  style={{ width: "185px" }}
                  placeholder="Session UUID (optional)"
                  value={sessionFilter}
                  onChange={(e) => setSessionFilter(e.target.value)}
                />
                <button type="button" className="ev-btn ev-btn-secondary ev-btn-sm" onClick={() => void loadAll()}>
                  Filter
                </button>
              </div>
            </div>
            {standings.length === 0 ? (
              <EvEmptyState title="No houses configured" description="Create school houses to track inter-house competitions." />
            ) : (
              <div className="ev-table-wrap">
                <table className="ev-table">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>House</th>
                      <th>Points</th>
                      <th>Entries</th>
                    </tr>
                  </thead>
                  <tbody>
                    {standings.map((s) => (
                      <tr key={s.house_id}>
                        <td className="ev-tabular" style={{ fontWeight: 700, color: "var(--ev-navy)" }}>
                          #{s.rank}
                        </td>
                        <td>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", fontWeight: 700 }}>
                            <span style={{ width: 12, height: 12, borderRadius: 999, background: s.color_hex, border: "1px solid rgba(0,0,0,0.15)" }} />
                            {s.name}
                          </span>
                        </td>
                        <td className="ev-tabular" style={{ fontWeight: 700 }}>
                          {s.total_points}
                        </td>
                        <td className="ev-tabular">{s.entries_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
            <section className="ev-card">
              <div className="ev-card-header">
                <div>
                  <h2 className="ev-card-title ev-display">Create School House</h2>
                </div>
              </div>
              <form onSubmit={(e) => void handleCreateHouse(e)} className="ev-form-grid">
                <div className="ev-field">
                  <label className="ev-label" htmlFor="hs-name">
                    House Name *
                  </label>
                  <input id="hs-name" className="ev-input" required placeholder="Nalanda House" value={houseName} onChange={(e) => setHouseName(e.target.value)} />
                </div>
                <div className="ev-field">
                  <label className="ev-label" htmlFor="hs-col">
                    Color (#RRGGBB) *
                  </label>
                  <input id="hs-col" type="color" className="ev-input" style={{ height: 38, padding: 4 }} value={houseColor} onChange={(e) => setHouseColor(e.target.value)} />
                </div>
                <div className="ev-field ev-field-full">
                  <label className="ev-label" htmlFor="hs-motto">
                    Motto
                  </label>
                  <input id="hs-motto" className="ev-input" placeholder="Knowledge, Courage, Service" value={houseMotto} onChange={(e) => setHouseMotto(e.target.value)} />
                </div>
                <div className="ev-field ev-field-full">
                  <label className="ev-label" htmlFor="hs-master">
                    House Master Staff UUID (optional)
                  </label>
                  <input id="hs-master" className="ev-input" placeholder="Staff UUID" value={houseMaster} onChange={(e) => setHouseMaster(e.target.value)} />
                </div>
                <div className="ev-field ev-field-full">
                  <button type="submit" className="ev-btn ev-btn-primary" disabled={submitting}>
                    Create House
                  </button>
                </div>
              </form>
            </section>

            <section className="ev-card">
              <div className="ev-card-header">
                <div>
                  <h2 className="ev-card-title ev-display">Assign Student to House</h2>
                </div>
              </div>
              <form onSubmit={(e) => void handleAssignMember(e)} className="ev-form-grid">
                <div className="ev-field">
                  <label className="ev-label" htmlFor="hm-house">
                    House *
                  </label>
                  <select id="hm-house" className="ev-select" required value={memHouseId} onChange={(e) => setMemHouseId(e.target.value)}>
                    <option value="">Select house…</option>
                    {houses.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="ev-field">
                  <label className="ev-label" htmlFor="hm-role">
                    Role
                  </label>
                  <select id="hm-role" className="ev-select" value={memRole} onChange={(e) => setMemRole(e.target.value as HouseRole)}>
                    {HOUSE_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r.replace(/_/g, " ")}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="ev-field">
                  <label className="ev-label" htmlFor="hm-sess">
                    Academic Session UUID *
                  </label>
                  <input id="hm-sess" className="ev-input" required value={memSessionId} onChange={(e) => setMemSessionId(e.target.value)} />
                </div>
                <div className="ev-field">
                  <label className="ev-label" htmlFor="hm-stu">
                    Student UUID *
                  </label>
                  <input id="hm-stu" className="ev-input" required value={memStudentId} onChange={(e) => setMemStudentId(e.target.value)} />
                </div>
                <div className="ev-field ev-field-full">
                  <button type="submit" className="ev-btn ev-btn-secondary" disabled={submitting}>
                    Assign House Membership
                  </button>
                </div>
              </form>
            </section>
          </div>
        </div>
      ) : null}

      {tab === "points" ? (
        <div className="ev-grid-2">
          <section className="ev-card">
            <div className="ev-card-header">
              <div>
                <h2 className="ev-card-title ev-display">House Points Ledger</h2>
                <p className="ev-card-desc">Recent awards and deductions across inter-house events.</p>
              </div>
            </div>
            {points.length === 0 ? (
              <EvEmptyState title="No points recorded yet" description="Award house points to populate the ledger and leaderboard." />
            ) : (
              <div className="ev-table-wrap">
                <table className="ev-table">
                  <thead>
                    <tr>
                      <th>Points</th>
                      <th>Reason</th>
                      <th>Awarded</th>
                    </tr>
                  </thead>
                  <tbody>
                    {points.map((pt) => (
                      <tr key={pt.id}>
                        <td className="ev-tabular">
                          <EvBadge tone={pt.points > 0 ? "teal" : "coral"}>
                            {pt.points > 0 ? `+${pt.points}` : pt.points}
                          </EvBadge>
                        </td>
                        <td style={{ fontWeight: 600 }}>{pt.reason}</td>
                        <td className="ev-tabular" style={{ color: "var(--ev-muted)", whiteSpace: "nowrap" }}>
                          {formatEvDateTime(pt.awarded_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="ev-card">
            <div className="ev-card-header">
              <div>
                <h2 className="ev-card-title ev-display">Award / Deduct House Points</h2>
              </div>
            </div>
            <form onSubmit={(e) => void handleAwardPoints(e)} className="ev-form-grid">
              <div className="ev-field">
                <label className="ev-label" htmlFor="pt-house">
                  House *
                </label>
                <select id="pt-house" className="ev-select" required value={ptHouseId} onChange={(e) => setPtHouseId(e.target.value)}>
                  <option value="">Select house…</option>
                  {houses.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="pt-val">
                  Points (-1000 to +1000, non-zero) *
                </label>
                <input id="pt-val" type="number" min={-1000} max={1000} className="ev-input" required value={ptValue} onChange={(e) => setPtValue(e.target.value)} />
              </div>
              <div className="ev-field ev-field-full">
                <label className="ev-label" htmlFor="pt-sess">
                  Academic Session UUID *
                </label>
                <input id="pt-sess" className="ev-input" required value={ptSessionId} onChange={(e) => setPtSessionId(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="pt-stu">
                  Student UUID (optional)
                </label>
                <input id="pt-stu" className="ev-input" value={ptStudentId} onChange={(e) => setPtStudentId(e.target.value)} />
              </div>
              <div className="ev-field">
                <label className="ev-label" htmlFor="pt-ev">
                  Event UUID (optional)
                </label>
                <input id="pt-ev" className="ev-input" value={ptEventId} onChange={(e) => setPtEventId(e.target.value)} />
              </div>
              <div className="ev-field ev-field-full">
                <label className="ev-label" htmlFor="pt-reason">
                  Reason *
                </label>
                <input id="pt-reason" className="ev-input" required placeholder="First place in Senior Inter-House Debate" value={ptReason} onChange={(e) => setPtReason(e.target.value)} />
              </div>
              <div className="ev-field ev-field-full">
                <button type="submit" className="ev-btn ev-btn-primary" disabled={submitting}>
                  Record Points
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </>
  );
}
