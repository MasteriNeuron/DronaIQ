"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { StudentModulePermissions } from "../_lib/access";
import {
  apiRequest,
  formatDateShort,
  formatStudentInitials,
  type AcademicClassItem,
  type AcademicSectionItem,
  type CredentialRosterItem,
} from "../_lib/api";
import { EmptyBox, FeedbackBanner, GlassPanel, KpiTile, StatusPill } from "./StudentsUI";

export function StudentCardsClient({
  tenantId,
  perms,
}: {
  tenantId: string;
  perms: StudentModulePermissions;
}) {
  const [classes, setClasses] = useState<AcademicClassItem[]>([]);
  const [sections, setSections] = useState<AcademicSectionItem[]>([]);
  const [classId, setClassId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [roster, setRoster] = useState<CredentialRosterItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ tone: "ok" | "error" | "info"; text: string } | null>(null);

  const loadAcademics = useCallback(async () => {
    const [cls, sec] = await Promise.all([
      apiRequest<{ items: AcademicClassItem[] }>(tenantId, "/api/v1/academics/classes?limit=200"),
      apiRequest<{ items: AcademicSectionItem[] }>(tenantId, "/api/v1/academics/sections?limit=200"),
    ]);
    if (cls.ok) {
      const list = cls.data.items ?? [];
      setClasses(list);
      if (list[0]) setClassId((prev) => prev || list[0]!.id);
    }
    if (sec.ok) setSections(sec.data.items ?? []);
  }, [tenantId]);

  const loadRoster = useCallback(async () => {
    if (!perms.canManageCards || !classId) {
      setRoster([]);
      return;
    }
    setLoading(true);
    const sp = new URLSearchParams({ kind: "student", class_id: classId });
    if (sectionId) sp.set("section_id", sectionId);
    const res = await apiRequest<{ items: CredentialRosterItem[] }>(tenantId, `/api/v1/credentials/roster?${sp.toString()}`);
    if (res.ok) {
      setRoster(res.data.items ?? []);
    } else {
      setBanner({ tone: "error", text: res.error });
    }
    setLoading(false);
  }, [tenantId, perms.canManageCards, classId, sectionId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAcademics();
    });
    return () => {
      active = false;
    };
  }, [loadAcademics]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadRoster();
    });
    return () => {
      active = false;
    };
  }, [loadRoster]);

  const visibleSections = useMemo(
    () => (classId ? sections.filter((s) => s.class_id === classId) : []),
    [sections, classId],
  );

  const stats = useMemo(() => {
    const activeCards = roster.filter((r) => r.card_status === "active").length;
    const missingCards = roster.filter((r) => r.card_status !== "active").length;
    const withPhotos = roster.filter((r) => Boolean(r.has_photo || r.photo_path)).length;
    return { total: roster.length, activeCards, missingCards, withPhotos };
  }, [roster]);

  const handleBulkIssueMissing = async () => {
    if (!perms.canManageCards) return;
    const missingIds = roster.filter((r) => r.card_status !== "active").map((r) => r.subject_id).slice(0, 500);
    if (missingIds.length === 0) return;
    setBusy(true);
    setBanner(null);
    const res = await apiRequest(tenantId, "/api/v1/credentials/bulk", {
      method: "POST",
      body: JSON.stringify({ subject_type: "student", subject_ids: missingIds }),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setBanner({ tone: "ok", text: `Issued ID cards for ${missingIds.length} students without an active card.` });
    await loadRoster();
  };

  const handleIssueOne = async (studentId: string) => {
    if (!perms.canManageCards) return;
    setBusy(true);
    setBanner(null);
    const res = await apiRequest(tenantId, "/api/v1/credentials", {
      method: "POST",
      body: JSON.stringify({ subject_type: "student", subject_id: studentId }),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setBanner({ tone: "ok", text: "Student ID card issued." });
    await loadRoster();
  };

  const handleCardStatus = async (cardId: string, nextStatus: "lost" | "revoked") => {
    if (!perms.canManageCards) return;
    setBusy(true);
    const res = await apiRequest(tenantId, `/api/v1/credentials/${encodeURIComponent(cardId)}`, {
      method: "PATCH",
      body: JSON.stringify({ status: nextStatus }),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setBanner({ tone: "ok", text: `Card marked as ${nextStatus}.` });
    await loadRoster();
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Class Roster" value={stats.total} hint="Students in selected class" accent="#0A2142" />
        <KpiTile label="Active ID Cards" value={stats.activeCards} hint="Ready for PVC printing & gate scan" accent="#059669" />
        <KpiTile label="Pending Card Issue" value={stats.missingCards} hint="Eligible for one-click bulk issue" accent="#D49B27" />
        <KpiTile label="Photos Uploaded" value={stats.withPhotos} hint="Student portraits on file" accent="#0284C7" />
      </div>

      {banner ? <FeedbackBanner tone={banner.tone} text={banner.text} onClose={() => setBanner(null)} /> : null}

      <GlassPanel
        title="Student ID Cards & Printable Sheets"
        subtitle="Issue individual or class-wide student ID cards (CR80 / PVC 54 × 85.6 mm) and launch print-ready sheets."
        action={
          <>
            {classId ? (
              <a
                href={`/portal/print/cards/class/${encodeURIComponent(classId)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="m3-btn m3-btn-gold"
              >
                Print Class ID Sheet ↗
              </a>
            ) : null}
            {perms.canManageCards && stats.missingCards > 0 ? (
              <button type="button" onClick={handleBulkIssueMissing} disabled={busy} className="m3-btn m3-btn-primary">
                {busy ? "Issuing…" : `Bulk Issue Missing (${stats.missingCards})`}
              </button>
            ) : null}
          </>
        }
      >
        {!perms.canManageCards ? (
          <EmptyBox
            title="ID Card Desk Restricted"
            description="Managing and printing student ID cards requires credentials:manage permission (Principal or Admin Staff)."
          />
        ) : (
          <>
            <div className="mb-4 flex flex-wrap gap-2.5">
              <select
                className="m3-input w-auto text-xs"
                value={classId}
                onChange={(e) => {
                  setClassId(e.target.value);
                  setSectionId("");
                }}
                aria-label="Select class"
              >
                <option value="">Select class…</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                className="m3-input w-auto text-xs"
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                aria-label="Filter by section"
              >
                <option value="">All Sections</option>
                {visibleSections.map((s) => (
                  <option key={s.id} value={s.id}>
                    Section {s.name}
                  </option>
                ))}
              </select>
            </div>

            {loading ? (
              <p className="py-8 text-center text-xs text-slate-500">Loading student card roster…</p>
            ) : roster.length === 0 ? (
              <EmptyBox title="No students in this class roster" description="Select another class or allocate students to sections first." />
            ) : (
              <div className="m3-table-wrap">
                <table className="m3-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Photo</th>
                      <th>Card Status</th>
                      <th>Valid Until</th>
                      <th className="text-right">Card Actions & Print</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roster.map((item) => (
                      <tr key={item.subject_id}>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <span className="m3-avatar h-8 w-8 text-[11px]">{formatStudentInitials(item.full_name)}</span>
                            <div>
                              <p className="font-semibold text-[#0A2142]">{item.full_name}</p>
                              <p className="font-mono text-[11px] text-slate-500">
                                {item.admission_no ?? "—"}
                                {item.section_name ? ` • Sec ${item.section_name}` : ""}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td>
                          <StatusPill label={item.has_photo || item.photo_path ? "Photo Ready" : "No Photo"} tone={item.has_photo || item.photo_path ? "emerald" : "amber"} />
                        </td>
                        <td>
                          <StatusPill
                            label={item.card_status ? item.card_status : "Not Issued"}
                            tone={item.card_status === "active" ? "emerald" : item.card_status ? "rose" : "slate"}
                          />
                        </td>
                        <td className="text-xs text-slate-600">{formatDateShort(item.valid_to)}</td>
                        <td className="text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {item.card_status === "active" ? (
                              <>
                                <a
                                  href={`/portal/print/cards/student/${encodeURIComponent(item.subject_id)}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="m3-btn m3-btn-gold px-2.5 py-1 text-xs"
                                >
                                  Print Card ↗
                                </a>
                                {item.card_id ? (
                                  <>
                                    <button type="button" onClick={() => handleCardStatus(item.card_id!, "lost")} disabled={busy} className="m3-btn m3-btn-ghost px-2 py-1 text-xs">
                                      Lost
                                    </button>
                                    <button type="button" onClick={() => handleCardStatus(item.card_id!, "revoked")} disabled={busy} className="m3-btn m3-btn-danger px-2 py-1 text-xs">
                                      Revoke
                                    </button>
                                  </>
                                ) : null}
                              </>
                            ) : (
                              <button type="button" onClick={() => handleIssueOne(item.subject_id)} disabled={busy} className="m3-btn m3-btn-primary px-2.5 py-1 text-xs">
                                Issue Card
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </GlassPanel>
    </div>
  );
}
