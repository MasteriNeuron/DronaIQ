"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ACCOMMODATION_KINDS,
  deriveM34Capabilities,
  formatLabel,
  isTeacherSummaryProfile,
  m34SupportApi,
  M34ApiError,
  type AccommodationKind,
  type AccommodationRecord,
  type MyDuty,
  type SupportProfileFull,
} from "../_lib/api";
import {
  DutyChipBar,
  EmptyState,
  ErrorBanner,
  GlassCard,
  NoticeBanner,
  StatusBadge,
  SupportBoundaryBanner,
  SupportHero,
} from "../_components/SupportUI";

interface AccRow extends AccommodationRecord {
  student_name: string;
}

export default function EducationalAccommodationsPage() {
  const [duties, setDuties] = useState<MyDuty[]>([]);
  const [rows, setRows] = useState<AccRow[]>([]);
  const [kindFilter, setKindFilter] = useState<AccommodationKind | "">("");
  const [statusFilter, setStatusFilter] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myDuties, profs] = await Promise.all([
        m34SupportApi.myDuties(),
        m34SupportApi.listProfiles({ limit: 50 }),
      ]);
      setDuties(myDuties);
      const fullProfiles = profs.filter((p): p is SupportProfileFull => !isTeacherSummaryProfile(p));
      const lists = await Promise.all(
        fullProfiles.map(async (p) => {
          try {
            const accs = await m34SupportApi.listAccommodations(p.id);
            return accs.map((a) => ({
              ...a,
              student_name: p.student_name || `Student ${p.student_id.slice(0, 8)}`,
            }));
          } catch {
            return [];
          }
        }),
      );
      setRows(lists.flat());
    } catch (e) {
      setError(e instanceof M34ApiError ? e.message : "Failed to load accommodations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const caps = deriveM34Capabilities(duties);

  async function decide(id: string, approve: boolean) {
    const note = (notes[id] || "").trim();
    if (!approve && note.length < 3) {
      setError("A rejection reason of at least 3 characters is required.");
      return;
    }
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await m34SupportApi.decideAccommodation(id, { approve, note: note || undefined });
      setNotice(approve ? "Accommodation approved." : "Accommodation rejected.");
      await load();
    } catch (e) {
      setError(
        e instanceof M34ApiError && e.status === 403
          ? "Not permitted. Requesters cannot approve their own accommodation requests."
          : e instanceof M34ApiError
            ? e.message
            : "Decision failed.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function withdrawAcc(id: string) {
    const reason = (notes[id] || "").trim();
    if (reason.length < 3) {
      setError("Enter a withdrawal reason (at least 3 characters) in the note field first.");
      return;
    }
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await m34SupportApi.withdrawAccommodation(id, { reason });
      setNotice("Accommodation withdrawn.");
      await load();
    } catch (e) {
      setError(e instanceof M34ApiError ? e.message : "Withdrawal failed.");
    } finally {
      setBusyId(null);
    }
  }

  const filtered = rows.filter(
    (r) =>
      (!kindFilter || r.kind === kindFilter) &&
      (!statusFilter || r.status === statusFilter),
  );

  return (
    <div className="sup-stack">
      <SupportHero
        title="Educational Accommodations"
        subtitle="Classroom, material, assistive, communication, timetable, and examination accommodation records with maker-checker approval, effective windows, and withdrawal history."
      />

      <DutyChipBar duties={duties} />
      <SupportBoundaryBanner showExamNotice />
      <ErrorBanner message={error} />
      <NoticeBanner message={notice} />

      <GlassCard
        title="Accommodation Register"
        subtitle="Request new accommodations directly inside each student's Support Profile workspace."
        actions={
          <div className="sup-row-actions">
            <select
              className="sup-select"
              style={{ width: "160px" }}
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as AccommodationKind | "")}
            >
              <option value="">All Kinds</option>
              {ACCOMMODATION_KINDS.map((k) => (
                <option key={k} value={k}>
                  {formatLabel(k)}
                </option>
              ))}
            </select>
            <select
              className="sup-select"
              style={{ width: "150px" }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="requested">Requested</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="withdrawn">Withdrawn</option>
              <option value="expired">Expired</option>
            </select>
          </div>
        }
      >
        {loading ? (
          <EmptyState message="Loading accommodations…" />
        ) : filtered.length === 0 ? (
          <EmptyState message="No accommodations match the selected filters." />
        ) : (
          <div className="sup-table-wrap">
            <table className="sup-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Kind</th>
                  <th>Instruction</th>
                  <th>Effective Window</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <Link
                        href={`/admin/student-support/profiles/${a.profile_id}?tab=accommodations`}
                        style={{ fontWeight: 600, color: "#10243D", textDecoration: "none" }}
                      >
                        {a.student_name}
                      </Link>
                    </td>
                    <td>
                      <span className="sup-badge sup-badge-navy">{formatLabel(a.kind)}</span>
                      {a.kind === "exam" ? (
                        <div style={{ fontSize: "0.7rem", color: "#7c5b14", marginTop: "0.2rem" }}>
                          Record only (no M5/M9/M10 sync)
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <div>{a.instruction}</div>
                      {a.decision_note ? (
                        <div style={{ fontSize: "0.75rem", color: "#52627a", marginTop: "0.2rem" }}>
                          Note: {a.decision_note}
                        </div>
                      ) : null}
                    </td>
                    <td className="sup-tabular">
                      {a.effective_from} → {a.effective_to || "Open"}
                    </td>
                    <td>
                      <StatusBadge status={a.status} />
                    </td>
                    <td>
                      <div className="sup-stack" style={{ gap: "0.35rem" }}>
                        {(a.status === "requested" || a.status === "approved") ? (
                          <input
                            type="text"
                            className="sup-input"
                            style={{ width: "170px" }}
                            placeholder="Note / withdrawal reason"
                            value={notes[a.id] || ""}
                            onChange={(e) => setNotes((prev) => ({ ...prev, [a.id]: e.target.value }))}
                          />
                        ) : null}
                        <div className="sup-row-actions">
                          {a.status === "requested" && caps.canApprovePlansAndAccommodations ? (
                            <>
                              <button
                                type="button"
                                className="sup-btn sup-btn-primary sup-btn-sm"
                                disabled={busyId === a.id}
                                onClick={() => void decide(a.id, true)}
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                className="sup-btn sup-btn-danger sup-btn-sm"
                                disabled={busyId === a.id}
                                onClick={() => void decide(a.id, false)}
                              >
                                Reject
                              </button>
                            </>
                          ) : null}
                          {a.status === "requested" || a.status === "approved" ? (
                            <button
                              type="button"
                              className="sup-btn sup-btn-outline sup-btn-sm"
                              disabled={busyId === a.id}
                              onClick={() => void withdrawAcc(a.id)}
                            >
                              Withdraw
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
}
