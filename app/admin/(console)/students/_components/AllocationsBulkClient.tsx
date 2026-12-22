"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { StudentModulePermissions } from "../_lib/access";
import {
  apiRequest,
  downloadApiFile,
  formatDateShort,
  type AcademicClassItem,
  type AcademicSectionItem,
  type AcademicSessionItem,
  type BulkImportJobItem,
  type BulkImportRunResult,
  type EnrollmentStatus,
  type StudentListItem,
} from "../_lib/api";
import { EmptyBox, FeedbackBanner, Field, GlassPanel, KpiTile, StatusPill } from "./StudentsUI";

export function AllocationsBulkClient({
  tenantId,
  perms,
}: {
  tenantId: string;
  perms: StudentModulePermissions;
}) {
  const [sessions, setSessions] = useState<AcademicSessionItem[]>([]);
  const [classes, setClasses] = useState<AcademicClassItem[]>([]);
  const [sections, setSections] = useState<AcademicSectionItem[]>([]);
  const [students, setStudents] = useState<StudentListItem[]>([]);
  const [jobs, setJobs] = useState<BulkImportJobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ tone: "ok" | "error" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Allocation form
  const [allocStudentId, setAllocStudentId] = useState("");
  const [allocSessionId, setAllocSessionId] = useState("");
  const [allocSectionId, setAllocSectionId] = useState("");
  const [allocRollNo, setAllocRollNo] = useState("");
  const [allocStatus, setAllocStatus] = useState<EnrollmentStatus>("enrolled");

  // Bulk CSV state
  const [csvText, setCsvText] = useState("");
  const [bulkResult, setBulkResult] = useState<BulkImportRunResult | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    const [ss, cls, sec, stu, jb] = await Promise.all([
      apiRequest<{ items: AcademicSessionItem[] }>(tenantId, "/api/v1/academics/sessions?limit=50"),
      apiRequest<{ items: AcademicClassItem[] }>(tenantId, "/api/v1/academics/classes?limit=200"),
      apiRequest<{ items: AcademicSectionItem[] }>(tenantId, "/api/v1/academics/sections?limit=200"),
      apiRequest<{ items: StudentListItem[] }>(tenantId, "/api/v1/students?limit=200"),
      perms.canBulkImport
        ? apiRequest<{ items: BulkImportJobItem[] }>(tenantId, "/api/v1/bulk-import/jobs?limit=20")
        : Promise.resolve({ ok: true as const, data: { items: [] as BulkImportJobItem[] } }),
    ]);

    if (ss.ok) {
      const list = ss.data.items ?? [];
      setSessions(list);
      const act = list.find((s) => s.is_active || s.status === "active") ?? list[0];
      if (act) setAllocSessionId((prev) => prev || act.id);
    }
    if (cls.ok) setClasses(cls.data.items ?? []);
    if (sec.ok) setSections(sec.data.items ?? []);
    if (stu.ok) setStudents(stu.data.items ?? []);
    if (jb.ok) setJobs(jb.data.items ?? []);
    setLoading(false);
  }, [tenantId, perms.canBulkImport]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAll();
    });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c.name])), [classes]);
  const sectionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of students) {
      const sid = s.enrollment?.section_id;
      if (sid && s.status === "active") counts.set(sid, (counts.get(sid) ?? 0) + 1);
    }
    return counts;
  }, [students]);

  const handleActivateSession = async (sessionId: string) => {
    if (!perms.canManageAcademics) return;
    setBusy(true);
    setBanner(null);
    const res = await apiRequest(tenantId, `/api/v1/academics/sessions/${encodeURIComponent(sessionId)}/activate`, {
      method: "POST",
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setBanner({ tone: "ok", text: "Academic session activated." });
    await loadAll();
  };

  const handleAllocate = async (e: FormEvent) => {
    e.preventDefault();
    if (!perms.canWrite || !allocStudentId || !allocSessionId || !allocSectionId) return;
    setBusy(true);
    setBanner(null);
    const res = await apiRequest(tenantId, `/api/v1/students/${encodeURIComponent(allocStudentId)}/enrollments`, {
      method: "POST",
      body: JSON.stringify({
        academic_session_id: allocSessionId,
        section_id: allocSectionId,
        roll_no: allocRollNo ? Number(allocRollNo) : null,
        enrollment_status: allocStatus,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setBanner({ tone: "ok", text: "Student allocated to class section and session." });
    setAllocRollNo("");
    await loadAll();
  };

  const handleCsvFile = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setBulkResult(null);
  };

  const runBulkImport = async (dryRun: boolean) => {
    if (!perms.canBulkImport || !csvText.trim()) return;
    setBusy(true);
    setBanner(null);
    setBulkResult(null);
    const res = await apiRequest<BulkImportRunResult>(
      tenantId,
      `/api/v1/bulk-import/students${dryRun ? "?dry_run=1" : ""}`,
      {
        method: "POST",
        body: JSON.stringify({ csv: csvText, dry_run: dryRun }),
      },
    );
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setBulkResult(res.data);
    setBanner({
      tone: "ok",
      text: dryRun
        ? "CSV dry-run validation completed. Review any row errors before committing."
        : "Bulk student import executed successfully.",
    });
    if (!dryRun) await loadAll();
  };

  const activeSession = sessions.find((s) => s.is_active || s.status === "active");

  return (
    <div className="space-y-5">
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Academic Sessions" value={sessions.length} hint={activeSession ? `Active: ${activeSession.name}` : "No active session"} accent="#0A2142" />
        <KpiTile label="Classes Configured" value={classes.length} hint="From M5 Academics contract" accent="#D49B27" />
        <KpiTile label="Active Sections" value={sections.length} hint="Section capacity & roster tracking" accent="#0284C7" />
        <KpiTile label="Bulk Import Runs" value={jobs.length} hint="Audited CSV import jobs" accent="#059669" />
      </div>

      {banner ? <FeedbackBanner tone={banner.tone} text={banner.text} onClose={() => setBanner(null)} /> : null}

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Academic Sessions */}
        <GlassPanel title="Academic Sessions" subtitle="Active session governs default enrollments, attendance, and promotions.">
          {loading ? (
            <p className="text-xs text-slate-500">Loading sessions…</p>
          ) : sessions.length === 0 ? (
            <EmptyBox title="No academic sessions" description="Create an academic session in Classes & Sections setup to start enrolling students." />
          ) : (
            <div className="space-y-2.5">
              {sessions.map((s) => {
                const isAct = Boolean(s.is_active || s.status === "active");
                return (
                  <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/90 px-4 py-3">
                    <div>
                      <p className="text-sm font-semibold text-[#0A2142]">{s.name}</p>
                      <p className="text-xs text-slate-500">
                        {formatDateShort(s.starts_on)} – {formatDateShort(s.ends_on)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill label={isAct ? "Active Session" : s.status ?? "Inactive"} tone={isAct ? "emerald" : "slate"} />
                      {!isAct && perms.canManageAcademics ? (
                        <button type="button" onClick={() => handleActivateSession(s.id)} disabled={busy} className="m3-btn m3-btn-ghost px-2.5 py-1 text-xs">
                          Activate
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </GlassPanel>

        {/* Quick Student Allocation */}
        <GlassPanel
          title="Class, Section & Session Allocation"
          subtitle="Assign or move a student into a class section for any academic session."
        >
          {!perms.canWrite ? (
            <EmptyBox title="Read-only access" description="Only Principal and Admin Staff can allocate or reassign students across sections." />
          ) : (
            <form onSubmit={handleAllocate} className="space-y-3.5">
              <Field label="Student" required>
                <select className="m3-input" value={allocStudentId} onChange={(e) => setAllocStudentId(e.target.value)} required>
                  <option value="">Select student…</option>
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.full_name} ({st.admission_no}){st.class_label ? ` — ${st.class_label}${st.section ? ` ${st.section}` : ""}` : ""}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Academic Session" required>
                  <select className="m3-input" value={allocSessionId} onChange={(e) => setAllocSessionId(e.target.value)} required>
                    <option value="">Select session…</option>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Target Class & Section" required>
                  <select className="m3-input" value={allocSectionId} onChange={(e) => setAllocSectionId(e.target.value)} required>
                    <option value="">Select section…</option>
                    {sections.map((sec) => (
                      <option key={sec.id} value={sec.id}>
                        {`${classMap.get(sec.class_id) ?? "Class"} – ${sec.name}`}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Roll Number">
                  <input type="number" min={1} max={9999} className="m3-input" value={allocRollNo} onChange={(e) => setAllocRollNo(e.target.value)} placeholder="Optional" />
                </Field>
                <Field label="Enrollment Status">
                  <select className="m3-input" value={allocStatus} onChange={(e) => setAllocStatus(e.target.value as EnrollmentStatus)}>
                    <option value="enrolled">Enrolled</option>
                    <option value="promoted">Promoted</option>
                    <option value="detained">Detained</option>
                    <option value="transferred">Transferred</option>
                    <option value="withdrawn">Withdrawn</option>
                  </select>
                </Field>
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={busy} className="m3-btn m3-btn-primary">
                  {busy ? "Allocating…" : "Save Allocation"}
                </button>
              </div>
            </form>
          )}
        </GlassPanel>
      </div>

      {/* Section Capacity Matrix */}
      <GlassPanel title="Section Strength & Capacity" subtitle="Live active student count across configured class sections.">
        {sections.length === 0 ? (
          <EmptyBox title="No sections configured" description="Configure classes and sections in Academics to view section strength." />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sections.map((sec) => {
              const count = sectionCounts.get(sec.id) ?? 0;
              const cap = sec.capacity ?? 40;
              const pct = Math.min(100, Math.round((count / Math.max(cap, 1)) * 100));
              return (
                <div key={sec.id} className="rounded-xl border border-slate-200/80 bg-white/90 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-[#0A2142]">
                      {`${classMap.get(sec.class_id) ?? "Class"} – ${sec.name}`}
                    </p>
                    <StatusPill label={`${count} / ${cap}`} tone={pct >= 95 ? "rose" : pct >= 80 ? "amber" : "emerald"} />
                  </div>
                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: pct >= 95 ? "#e11d48" : pct >= 80 ? "#d97706" : "#0A2142",
                      }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    {pct}% occupied{sec.room_no ? ` • Room ${sec.room_no}` : ""}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </GlassPanel>

      {/* Bulk Operations (CSV Import & Export) */}
      {perms.canBulkImport ? (
        <GlassPanel
          title="Bulk Student Import & Export"
          subtitle="Validate CSV rows with a safe dry-run before importing. Medical notes and APAAR IDs are excluded from CSV exports for DPDP privacy."
          action={
            <>
              <button
                type="button"
                onClick={() => {
                  void downloadApiFile(tenantId, "/api/v1/bulk-import/students/template", "students-import-template.csv").then((err) => {
                    if (err) setBanner({ tone: "error", text: err });
                  });
                }}
                className="m3-btn m3-btn-ghost"
              >
                Download CSV Template ↓
              </button>
              <button
                type="button"
                onClick={() => {
                  void downloadApiFile(tenantId, "/api/v1/exports/students", "students.csv").then((err) => {
                    if (err) setBanner({ tone: "error", text: err });
                  });
                }}
                className="m3-btn m3-btn-gold"
              >
                Export All Students CSV ↓
              </button>
            </>
          }
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleCsvFile(e.target.files?.[0] ?? null)}
                className="text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-300 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#0A2142]"
              />
            </div>
            <Field label="CSV Payload" hint="Upload a .csv file above or paste CSV rows matching the official template.">
              <textarea
                className="m3-input min-h-[120px] font-mono text-xs"
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder="admission_no,full_name,guardian_name,guardian_phone,..."
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => runBulkImport(true)} disabled={busy || !csvText.trim()} className="m3-btn m3-btn-ghost">
                {busy ? "Validating…" : "Validate Dry-Run"}
              </button>
              <button type="button" onClick={() => runBulkImport(false)} disabled={busy || !csvText.trim()} className="m3-btn m3-btn-primary">
                {busy ? "Importing…" : "Commit Bulk Import"}
              </button>
            </div>

            {bulkResult ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-4 text-xs">
                <p className="font-bold text-[#0A2142]">
                  {bulkResult.dry_run ? "Dry-Run Validation Summary" : "Import Result"}
                </p>
                <p className="mt-1 text-slate-600">
                  Total: {bulkResult.total ?? 0} • Succeeded: {bulkResult.succeeded ?? bulkResult.created ?? 0} • Failed: {bulkResult.failed ?? bulkResult.errors?.length ?? 0}
                </p>
                {bulkResult.errors && bulkResult.errors.length > 0 ? (
                  <ul className="mt-2 max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-rose-700">
                    {bulkResult.errors.slice(0, 20).map((err, idx) => (
                      <li key={idx}>
                        Row {err.row ?? err.line ?? idx + 1}: {err.message ?? err.error ?? "Invalid row"}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>

          {jobs.length > 0 ? (
            <div className="mt-5">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Recent Bulk Import Jobs</h3>
              <div className="m3-table-wrap">
                <table className="m3-table">
                  <thead>
                    <tr>
                      <th>Entity</th>
                      <th>Status</th>
                      <th>Total</th>
                      <th>Succeeded</th>
                      <th>Failed</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {jobs.map((j) => (
                      <tr key={j.id}>
                        <td className="font-semibold text-[#0A2142]">{j.entity}</td>
                        <td>
                          <StatusPill label={j.status} tone={j.status === "completed" ? "emerald" : j.status === "failed" ? "rose" : "amber"} />
                        </td>
                        <td>{j.total_rows ?? "—"}</td>
                        <td>{j.succeeded_rows ?? "—"}</td>
                        <td>{j.failed_rows ?? "—"}</td>
                        <td className="text-xs text-slate-600">{formatDateShort(j.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </GlassPanel>
      ) : null}
    </div>
  );
}
