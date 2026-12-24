"use client";

import { useCallback, useEffect, useState } from "react";
import { extApi, type ExtEnrolment, type ExtProgramme } from "../_lib/api";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "../_components/ExtDayUI";

export default function WaitlistPage() {
  const [waitlist, setWaitlist] = useState<ExtEnrolment[]>([]);
  const [programmes, setProgrammes] = useState<ExtProgramme[]>([]);
  const [progFilter, setProgFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [wl, progs] = await Promise.all([
        extApi.listEnrolments({ status: "waitlisted", programme_id: progFilter || undefined }),
        extApi.listProgrammes(),
      ]);
      wl.sort((a, b) => (a.waitlist_position ?? 9999) - (b.waitlist_position ?? 9999));
      setWaitlist(wl);
      setProgrammes(progs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load waitlist");
    } finally {
      setLoading(false);
    }
  }, [progFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function handlePromote(id: string) {
    setError(null);
    setNotice(null);
    try {
      await extApi.promoteWaitlist(id);
      setNotice("Waitlisted student promoted to active seat (server capacity lock verified).");
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Promotion blocked — programme capacity may still be full");
    }
  }

  const progMap = new Map(programmes.map((p) => [p.id, p]));

  return (
    <div>
      <PageHero
        title="Waitlist Queue & Promotion"
        subtitle="Ordered waitlist management with database-level row locking to guarantee zero overbooking during concurrent seat promotions."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <GlassCard
        title={`Ordered Waitlist (${waitlist.length})`}
        actions={
          <select className="ext-select" style={{ width: 220 }} value={progFilter} onChange={(e) => setProgFilter(e.target.value)}>
            <option value="">All Programmes</option>
            {programmes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.title}
              </option>
            ))}
          </select>
        }
      >
        {waitlist.length === 0 ? (
          <EmptyState message={loading ? "Loading waitlist…" : "No students are currently on the waitlist."} />
        ) : (
          <div className="ext-table-wrap">
            <table className="ext-table">
              <thead>
                <tr>
                  <th>Queue #</th>
                  <th>Student</th>
                  <th>Programme</th>
                  <th>Seat Availability</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {waitlist.map((w) => {
                  const prog = progMap.get(w.programme_id);
                  const openSeats = prog ? Math.max(0, prog.capacity - prog.active_enrolments) : 0;
                  return (
                    <tr key={w.id}>
                      <td className="ext-tabular"><strong>#{w.waitlist_position ?? "—"}</strong></td>
                      <td><strong>{w.student_name}</strong></td>
                      <td>{w.programme_title}</td>
                      <td className="ext-tabular">
                        {prog ? (
                          <span>
                            {prog.active_enrolments} / {prog.capacity}{" "}
                            {openSeats > 0 ? (
                              <strong style={{ color: "var(--ext-success)" }}>({openSeats} open)</strong>
                            ) : (
                              <span style={{ color: "var(--ext-danger)" }}>(Full)</span>
                            )}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td><StatusPill status={w.status} /></td>
                      <td>
                        <button
                          type="button"
                          className="ext-btn ext-btn-primary ext-btn-sm"
                          onClick={() => void handlePromote(w.id)}
                        >
                          Promote to Active
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
}
