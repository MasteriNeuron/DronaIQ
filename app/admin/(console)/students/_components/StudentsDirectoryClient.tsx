"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { StudentModulePermissions } from "../_lib/access";
import {
  APAAR_STATUSES,
  STUDENT_STATUSES,
  apiRequest,
  buildStudentFilterQuery,
  formatDateShort,
  formatStudentInitials,
  type AcademicClassItem,
  type AcademicSectionItem,
  type AcademicSessionItem,
  type StudentListItem,
} from "../_lib/api";
import { StudentAdmitModal } from "./StudentAdmitModal";
import { StudentProfileDrawer } from "./StudentProfileDrawer";
import { ApaarBadge, EmptyBox, FeedbackBanner, GlassPanel, KpiTile, StatusPill, StudentStatusPill } from "./StudentsUI";

const PAGE_SIZE = 50;

export function StudentsDirectoryClient({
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
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [q, setQ] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [classId, setClassId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [status, setStatus] = useState("");
  const [apaarStatus, setApaarStatus] = useState("");
  const [offset, setOffset] = useState(0);

  // Modals / Drawers
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [showAdmit, setShowAdmit] = useState(false);

  const loadAcademics = useCallback(async () => {
    const [ss, cls, sec] = await Promise.all([
      apiRequest<{ items: AcademicSessionItem[] }>(tenantId, "/api/v1/academics/sessions?limit=50"),
      apiRequest<{ items: AcademicClassItem[] }>(tenantId, "/api/v1/academics/classes?limit=200"),
      apiRequest<{ items: AcademicSectionItem[] }>(tenantId, "/api/v1/academics/sections?limit=200"),
    ]);
    if (ss.ok) setSessions(ss.data.items ?? []);
    if (cls.ok) setClasses(cls.data.items ?? []);
    if (sec.ok) setSections(sec.data.items ?? []);
  }, [tenantId]);

  const loadStudents = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = buildStudentFilterQuery({
      academic_session_id: sessionId || undefined,
      class_id: classId || undefined,
      section_id: sectionId || undefined,
      status: status || undefined,
      apaar_status: apaarStatus || undefined,
      q: q || undefined,
      limit: PAGE_SIZE,
      offset,
    });
    const res = await apiRequest<{ total: number; items: StudentListItem[] }>(tenantId, `/api/v1/students${qs}`);
    if (res.ok) {
      setStudents(res.data.items ?? []);
      setTotal(res.data.total ?? 0);
    } else {
      setError(res.error);
    }
    setLoading(false);
  }, [tenantId, sessionId, classId, sectionId, status, apaarStatus, q, offset]);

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
      if (active) void loadStudents();
    });
    return () => {
      active = false;
    };
  }, [loadStudents]);

  const visibleSections = useMemo(
    () => (classId ? sections.filter((s) => s.class_id === classId) : sections),
    [sections, classId],
  );
  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c.name])), [classes]);

  const kpis = useMemo(() => {
    const activeCount = students.filter((s) => s.status === "active").length;
    const rteCount = students.filter((s) => s.rte_beneficiary).length;
    const apaarReady = students.filter((s) => s.apaar_status === "verified" || s.apaar_status === "generated").length;
    const penCount = students.filter((s) => Boolean(s.pen_number)).length;
    return { activeCount, rteCount, apaarReady, penCount };
  }, [students]);

  const exportUrl = useMemo(() => {
    const qs = buildStudentFilterQuery({
      academic_session_id: sessionId || undefined,
      class_id: classId || undefined,
      section_id: sectionId || undefined,
      status: status || undefined,
      apaar_status: apaarStatus || undefined,
      q: q || undefined,
    });
    return `/api/v1/exports/students${qs}`;
  }, [sessionId, classId, sectionId, status, apaarStatus, q]);

  const resetFilters = () => {
    setQ("");
    setSessionId("");
    setClassId("");
    setSectionId("");
    setStatus("");
    setApaarStatus("");
    setOffset(0);
  };

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Matching Students" value={total} hint={`Showing ${students.length} on this page`} accent="#0A2142" />
        <KpiTile label="Active on Page" value={kpis.activeCount} hint="Current active enrollments" accent="#059669" />
        <KpiTile label="UDISE+ PEN Recorded" value={kpis.penCount} hint={`${kpis.apaarReady} APAAR generated / verified`} accent="#D49B27" />
        <KpiTile label="RTE Beneficiaries" value={kpis.rteCount} hint="Right to Education 25% quota" accent="#0284C7" />
      </div>

      {error ? <FeedbackBanner tone="error" text={error} onClose={() => setError(null)} /> : null}

      {/* Search & Filter Panel */}
      <GlassPanel
        title="Student Directory"
        subtitle="Search by student name, admission number, or 11-digit UDISE+ PEN. Click any student to open their 360° profile."
        action={
          <>
            {perms.canBulkImport ? (
              <a href={exportUrl} className="m3-btn m3-btn-ghost">
                Export CSV ↓
              </a>
            ) : null}
            {perms.canWrite ? (
              <button type="button" onClick={() => setShowAdmit(true)} className="m3-btn m3-btn-gold">
                + Admit Student
              </button>
            ) : null}
          </>
        }
      >
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <div className="sm:col-span-2">
            <input
              type="search"
              className="m3-input"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setOffset(0);
              }}
              placeholder="Search name, admission no., or 11-digit PEN…"
              aria-label="Search students"
            />
          </div>
          <select
            className="m3-input"
            value={sessionId}
            onChange={(e) => {
              setSessionId(e.target.value);
              setOffset(0);
            }}
            aria-label="Filter by academic session"
          >
            <option value="">All Sessions</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            className="m3-input"
            value={classId}
            onChange={(e) => {
              setClassId(e.target.value);
              setSectionId("");
              setOffset(0);
            }}
            aria-label="Filter by class"
          >
            <option value="">All Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            className="m3-input"
            value={sectionId}
            onChange={(e) => {
              setSectionId(e.target.value);
              setOffset(0);
            }}
            aria-label="Filter by section"
          >
            <option value="">All Sections</option>
            {visibleSections.map((sec) => (
              <option key={sec.id} value={sec.id}>
                {`${classMap.get(sec.class_id) ?? "Class"} – ${sec.name}`}
              </option>
            ))}
          </select>
          <select
            className="m3-input"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setOffset(0);
            }}
            aria-label="Filter by lifecycle status"
          >
            <option value="">All Statuses</option>
            {STUDENT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st.charAt(0).toUpperCase() + st.slice(1)}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="m3-input w-auto text-xs"
              value={apaarStatus}
              onChange={(e) => {
                setApaarStatus(e.target.value);
                setOffset(0);
              }}
              aria-label="Filter by APAAR status"
            >
              <option value="">All APAAR Statuses</option>
              {APAAR_STATUSES.map((st) => (
                <option key={st} value={st}>
                  APAAR: {st.replace(/_/g, " ")}
                </option>
              ))}
            </select>
            {(q || sessionId || classId || sectionId || status || apaarStatus) ? (
              <button type="button" onClick={resetFilters} className="text-xs font-semibold text-[#0A2142] underline underline-offset-2">
                Clear filters
              </button>
            ) : null}
          </div>
          <p className="text-xs text-slate-500">
            {total === 0 ? "0 records" : `Showing ${offset + 1}–${Math.min(offset + students.length, total)} of ${total}`}
          </p>
        </div>

        {/* Table */}
        <div className="mt-4">
          {loading ? (
            <div className="rounded-xl border border-slate-200/80 bg-white/70 p-10 text-center text-sm text-slate-500">
              Loading student records…
            </div>
          ) : students.length === 0 ? (
            <EmptyBox
              title="No matching students found"
              description={
                q || sessionId || classId || sectionId || status || apaarStatus
                  ? "Try clearing one or more filters to broaden the directory view."
                  : "Admit your first student or import a CSV roster from the Class & Bulk Ops tab."
              }
              action={
                perms.canWrite ? (
                  <button type="button" onClick={() => setShowAdmit(true)} className="m3-btn m3-btn-primary">
                    + Admit Student
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="m3-table-wrap">
              <table className="m3-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Admission No.</th>
                    <th>Class & Section</th>
                    <th>Lifecycle</th>
                    <th>UDISE+ / APAAR</th>
                    <th>Admitted</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => (
                    <tr key={s.id} className="cursor-pointer" onClick={() => setSelectedStudentId(s.id)}>
                      <td>
                        <div className="flex items-center gap-3">
                          <span className="m3-avatar h-9 w-9 text-xs">{formatStudentInitials(s.full_name)}</span>
                          <div>
                            <p className="font-semibold text-[#0A2142]">{s.full_name}</p>
                            <p className="text-[11px] text-slate-500">
                              {s.gender ? s.gender.charAt(0).toUpperCase() + s.gender.slice(1) : "—"}
                              {s.dob ? ` • DOB ${formatDateShort(s.dob)}` : ""}
                              {s.rte_beneficiary ? " • RTE" : ""}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="font-mono text-xs font-semibold text-slate-700">{s.admission_no}</span>
                      </td>
                      <td>
                        <div className="text-xs font-semibold text-[#0A2142]">
                          {s.class_label ? `${s.class_label}${s.section ? ` – ${s.section}` : ""}` : "Unallocated"}
                        </div>
                        {s.enrollment?.roll_no ? (
                          <div className="text-[11px] text-slate-500">Roll #{s.enrollment.roll_no}</div>
                        ) : null}
                      </td>
                      <td>
                        <StudentStatusPill status={s.status} />
                      </td>
                      <td>
                        <div className="flex flex-col items-start gap-1">
                          <ApaarBadge status={s.apaar_status} />
                          {s.pen_number ? <StatusPill label={`PEN ${s.pen_number}`} tone="slate" /> : null}
                        </div>
                      </td>
                      <td className="text-xs text-slate-600">{formatDateShort(s.admission_date)}</td>
                      <td className="text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          <button type="button" onClick={() => setSelectedStudentId(s.id)} className="m3-btn m3-btn-ghost px-2.5 py-1 text-xs">
                            Profile
                          </button>
                          <a
                            href={`/portal/print/cards/student/${encodeURIComponent(s.id)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="m3-btn m3-btn-ghost px-2.5 py-1 text-xs"
                          >
                            ID Card
                          </a>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Pagination */}
        {total > PAGE_SIZE ? (
          <div className="mt-4 flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
              className="m3-btn m3-btn-ghost"
            >
              ← Previous
            </button>
            <span className="text-xs font-medium text-slate-600">
              Page {Math.floor(offset / PAGE_SIZE) + 1} of {Math.ceil(total / PAGE_SIZE)}
            </span>
            <button
              type="button"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
              className="m3-btn m3-btn-ghost"
            >
              Next →
            </button>
          </div>
        ) : null}
      </GlassPanel>

      {selectedStudentId ? (
        <StudentProfileDrawer
          tenantId={tenantId}
          studentId={selectedStudentId}
          perms={perms}
          sessions={sessions}
          classes={classes}
          sections={sections}
          onClose={() => setSelectedStudentId(null)}
          onUpdated={() => {
            void loadStudents();
          }}
        />
      ) : null}

      {showAdmit ? (
        <StudentAdmitModal
          tenantId={tenantId}
          sessions={sessions}
          classes={classes}
          sections={sections}
          onClose={() => setShowAdmit(false)}
          onCreated={() => {
            void loadStudents();
          }}
        />
      ) : null}
    </div>
  );
}
