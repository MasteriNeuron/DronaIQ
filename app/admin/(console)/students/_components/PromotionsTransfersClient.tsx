"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { StudentModulePermissions } from "../_lib/access";
import {
  apiRequest,
  formatDateShort,
  validatePromotionDecisions,
  type AcademicClassItem,
  type AcademicSectionItem,
  type AcademicSessionItem,
  type PromotionAction,
  type PromotionBatchItem,
  type PromotionPreviewResult,
  type StudentListItem,
  type StudentStatus,
} from "../_lib/api";
import { EmptyBox, FeedbackBanner, Field, GlassPanel, KpiTile, StatusPill, StudentStatusPill } from "./StudentsUI";

interface DecisionRow {
  student_id: string;
  full_name: string;
  admission_no: string;
  action: PromotionAction;
  target_class_id: string;
  target_section_id: string;
  new_roll_no: string;
  included: boolean;
}

export function PromotionsTransfersClient({
  tenantId,
  perms,
}: {
  tenantId: string;
  perms: StudentModulePermissions;
}) {
  const [sessions, setSessions] = useState<AcademicSessionItem[]>([]);
  const [classes, setClasses] = useState<AcademicClassItem[]>([]);
  const [sections, setSections] = useState<AcademicSectionItem[]>([]);
  const [batches, setBatches] = useState<PromotionBatchItem[]>([]);
  const [allStudents, setAllStudents] = useState<StudentListItem[]>([]);

  // Wizard selectors
  const [fromSessionId, setFromSessionId] = useState("");
  const [toSessionId, setToSessionId] = useState("");
  const [fromSectionId, setFromSectionId] = useState("");
  const [defaultTargetSectionId, setDefaultTargetSectionId] = useState("");
  const [rows, setRows] = useState<DecisionRow[]>([]);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [preview, setPreview] = useState<PromotionPreviewResult | null>(null);

  // Quick transfer / withdrawal status panel
  const [transferStudentId, setTransferStudentId] = useState("");
  const [transferStatus, setTransferStatus] = useState<StudentStatus>("transferred");

  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ tone: "ok" | "error" | "info"; text: string } | null>(null);

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c.name])), [classes]);
  const sessionMap = useMemo(() => new Map(sessions.map((s) => [s.id, s.name])), [sessions]);
  const sectionMap = useMemo(() => new Map(sections.map((s) => [s.id, s])), [sections]);
  const sectionLabelMap = useMemo(
    () => new Map(sections.map((s) => [s.id, `${classMap.get(s.class_id) ?? "Class"} – ${s.name}`])),
    [sections, classMap],
  );

  const loadMeta = useCallback(async () => {
    const [ss, cls, sec, bt, stu] = await Promise.all([
      apiRequest<{ items: AcademicSessionItem[] }>(tenantId, "/api/v1/academics/sessions?limit=50"),
      apiRequest<{ items: AcademicClassItem[] }>(tenantId, "/api/v1/academics/classes?limit=200"),
      apiRequest<{ items: AcademicSectionItem[] }>(tenantId, "/api/v1/academics/sections?limit=200"),
      perms.canPromoteRead
        ? apiRequest<{ items: PromotionBatchItem[] }>(tenantId, "/api/v1/promotion/batches")
        : Promise.resolve({ ok: true as const, data: { items: [] as PromotionBatchItem[] } }),
      apiRequest<{ items: StudentListItem[] }>(tenantId, "/api/v1/students?limit=200"),
    ]);
    if (ss.ok) {
      const list = ss.data.items ?? [];
      setSessions(list);
      const act = list.find((s) => s.is_active || s.status === "active") ?? list[0];
      if (act) setFromSessionId((prev) => prev || act.id);
    }
    if (cls.ok) setClasses(cls.data.items ?? []);
    if (sec.ok) setSections(sec.data.items ?? []);
    if (bt.ok) setBatches(bt.data.items ?? []);
    if (stu.ok) setAllStudents(stu.data.items ?? []);
  }, [tenantId, perms.canPromoteRead]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadMeta();
    });
    return () => {
      active = false;
    };
  }, [loadMeta]);

  const loadSectionStudents = useCallback(async () => {
    if (!fromSessionId || !fromSectionId) {
      setRows([]);
      setPreview(null);
      return;
    }
    setLoadingRoster(true);
    setPreview(null);
    const res = await apiRequest<{ items: StudentListItem[] }>(
      tenantId,
      `/api/v1/students?academic_session_id=${encodeURIComponent(fromSessionId)}&section_id=${encodeURIComponent(fromSectionId)}&status=active&limit=200`,
    );
    if (res.ok) {
      const targetSec = defaultTargetSectionId ? sectionMap.get(defaultTargetSectionId) : undefined;
      setRows(
        (res.data.items ?? []).map((st) => ({
          student_id: st.id,
          full_name: st.full_name,
          admission_no: st.admission_no,
          action: "promote",
          target_class_id: targetSec?.class_id ?? "",
          target_section_id: targetSec?.id ?? "",
          new_roll_no: "",
          included: true,
        })),
      );
    }
    setLoadingRoster(false);
  }, [tenantId, fromSessionId, fromSectionId, defaultTargetSectionId, sectionMap]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadSectionStudents();
    });
    return () => {
      active = false;
    };
  }, [loadSectionStudents]);

  const applyBulkTarget = (secId: string) => {
    setDefaultTargetSectionId(secId);
    const sec = sectionMap.get(secId);
    if (!sec) return;
    setRows((prev) =>
      prev.map((r) =>
        r.action === "graduate"
          ? r
          : { ...r, target_class_id: sec.class_id, target_section_id: sec.id },
      ),
    );
    setPreview(null);
  };

  const applyBulkAction = (action: PromotionAction) => {
    const sec = defaultTargetSectionId ? sectionMap.get(defaultTargetSectionId) : undefined;
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        action,
        target_class_id: action === "graduate" ? "" : r.target_class_id || sec?.class_id || "",
        target_section_id: action === "graduate" ? "" : r.target_section_id || sec?.id || "",
      })),
    );
    setPreview(null);
  };

  const buildPlanPayload = () => {
    const included = rows.filter((r) => r.included);
    const decisions = included.map((r) => ({
      student_id: r.student_id,
      action: r.action,
      ...(r.action !== "graduate"
        ? {
            target_class_id: r.target_class_id || undefined,
            target_section_id: r.target_section_id || undefined,
          }
        : {}),
      ...(r.new_roll_no ? { new_roll_no: Number(r.new_roll_no) } : {}),
    }));
    return {
      from_session_id: fromSessionId,
      to_session_id: toSessionId,
      from_section_id: fromSectionId,
      decisions,
    };
  };

  const handlePreview = async () => {
    if (!perms.canPromoteExecute) return;
    setBanner(null);
    if (!fromSessionId || !toSessionId || !fromSectionId) {
      setBanner({ tone: "error", text: "Choose From Session, To Session, and Source Section first." });
      return;
    }
    const plan = buildPlanPayload();
    const err = validatePromotionDecisions(plan.decisions);
    if (err) {
      setBanner({ tone: "error", text: err });
      return;
    }
    setBusy(true);
    const res = await apiRequest<PromotionPreviewResult>(tenantId, "/api/v1/promotion/preview", {
      method: "POST",
      body: JSON.stringify(plan),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setPreview(res.data);
    setBanner({ tone: "info", text: "Dry-run preview validated. Review the counts below and click Execute Promotion to commit." });
  };

  const handleExecute = async () => {
    if (!perms.canPromoteExecute || !preview) return;
    setBusy(true);
    setBanner(null);
    const plan = buildPlanPayload();
    const res = await apiRequest(tenantId, "/api/v1/promotion/execute", {
      method: "POST",
      body: JSON.stringify(plan),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setPreview(null);
    setBanner({ tone: "ok", text: "Section promotion batch executed atomically and logged to the audit trail." });
    await loadMeta();
    await loadSectionStudents();
  };

  const handleTransferStatusUpdate = async () => {
    if (!perms.canWrite || !transferStudentId) return;
    setBusy(true);
    setBanner(null);
    const res = await apiRequest(tenantId, `/api/v1/students/${encodeURIComponent(transferStudentId)}`, {
      method: "PATCH",
      body: JSON.stringify({ status: transferStatus }),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setBanner({ tone: "ok", text: `Student lifecycle status updated to ${transferStatus}.` });
    setTransferStudentId("");
    await loadMeta();
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Executed Batches" value={batches.length} hint="Historical section promotions" accent="#0A2142" />
        <KpiTile label="Section Roster Loaded" value={rows.length} hint="Active students in selected section" accent="#0284C7" />
        <KpiTile label="Transfer / Alumni" value={allStudents.filter((s) => s.status !== "active").length} hint="Graduated, transferred, or left" accent="#D49B27" />
        <KpiTile label="Execution Gate" value={perms.canPromoteExecute ? "Principal" : "View Only"} hint="Irreversible promotion safeguard" accent="#059669" />
      </div>

      {banner ? <FeedbackBanner tone={banner.tone} text={banner.text} onClose={() => setBanner(null)} /> : null}

      {/* Section Promotion Wizard */}
      <GlassPanel
        title="Section Promotion Wizard"
        subtitle="Preview and atomically promote, detain, or graduate an entire class section into the next academic session."
      >
        {!perms.canPromoteExecute ? (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950">
            Executing section promotions is restricted to the <strong>Principal</strong> role because it updates academic enrollments across sessions. You can inspect past promotion batches below.
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="From Academic Session">
            <select className="m3-input" value={fromSessionId} onChange={(e) => setFromSessionId(e.target.value)}>
              <option value="">Select source session…</option>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="To Academic Session">
            <select className="m3-input" value={toSessionId} onChange={(e) => setToSessionId(e.target.value)}>
              <option value="">Select target session…</option>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Source Section">
            <select className="m3-input" value={fromSectionId} onChange={(e) => setFromSectionId(e.target.value)}>
              <option value="">Select source section…</option>
              {sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sectionLabelMap.get(sec.id)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Default Target Section">
            <select className="m3-input" value={defaultTargetSectionId} onChange={(e) => applyBulkTarget(e.target.value)}>
              <option value="">Choose target section…</option>
              {sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sectionLabelMap.get(sec.id)}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {loadingRoster ? (
          <p className="mt-4 text-xs text-slate-500">Loading section roster…</p>
        ) : rows.length > 0 ? (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => applyBulkAction("promote")} className="m3-btn m3-btn-ghost text-xs">
                  Set All: Promote
                </button>
                <button type="button" onClick={() => applyBulkAction("detain")} className="m3-btn m3-btn-ghost text-xs">
                  Set All: Detain
                </button>
                <button type="button" onClick={() => applyBulkAction("graduate")} className="m3-btn m3-btn-ghost text-xs">
                  Set All: Graduate
                </button>
              </div>
              {perms.canPromoteExecute ? (
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={handlePreview} disabled={busy} className="m3-btn m3-btn-gold">
                    {busy ? "Validating…" : "1. Dry-Run Preview"}
                  </button>
                  <button type="button" onClick={handleExecute} disabled={busy || !preview} className="m3-btn m3-btn-primary">
                    {busy ? "Executing…" : "2. Execute Promotion"}
                  </button>
                </div>
              ) : null}
            </div>

            {preview ? (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-xs text-emerald-950">
                <span className="font-bold">Dry-Run Validated:</span>
                <StatusPill label={`Total: ${preview.counts.total}`} tone="navy" />
                <StatusPill label={`Promote: ${preview.counts.promote}`} tone="emerald" />
                <StatusPill label={`Detain: ${preview.counts.detain}`} tone="amber" />
                <StatusPill label={`Graduate: ${preview.counts.graduate}`} tone="sky" />
              </div>
            ) : null}

            <div className="m3-table-wrap">
              <table className="m3-table">
                <thead>
                  <tr>
                    <th>Include</th>
                    <th>Student</th>
                    <th>Decision</th>
                    <th>Target Class & Section</th>
                    <th>New Roll No.</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, idx) => (
                    <tr key={r.student_id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={r.included}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setRows((prev) => prev.map((item, i) => (i === idx ? { ...item, included: checked } : item)));
                            setPreview(null);
                          }}
                        />
                      </td>
                      <td>
                        <p className="font-semibold text-[#0A2142]">{r.full_name}</p>
                        <p className="font-mono text-[11px] text-slate-500">{r.admission_no}</p>
                      </td>
                      <td>
                        <select
                          className="m3-input w-auto text-xs"
                          value={r.action}
                          onChange={(e) => {
                            const nextAction = e.target.value as PromotionAction;
                            setRows((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      action: nextAction,
                                      target_class_id: nextAction === "graduate" ? "" : item.target_class_id,
                                      target_section_id: nextAction === "graduate" ? "" : item.target_section_id,
                                    }
                                  : item,
                              ),
                            );
                            setPreview(null);
                          }}
                        >
                          <option value="promote">Promote</option>
                          <option value="detain">Detain</option>
                          <option value="graduate">Graduate (Alumni)</option>
                        </select>
                      </td>
                      <td>
                        {r.action === "graduate" ? (
                          <span className="text-xs text-slate-500">Marks student as graduated</span>
                        ) : (
                          <select
                            className="m3-input text-xs"
                            value={r.target_section_id}
                            onChange={(e) => {
                              const sec = sectionMap.get(e.target.value);
                              setRows((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? { ...item, target_section_id: sec?.id ?? "", target_class_id: sec?.class_id ?? "" }
                                    : item,
                                ),
                              );
                              setPreview(null);
                            }}
                          >
                            <option value="">Choose target…</option>
                            {sections.map((sec) => (
                              <option key={sec.id} value={sec.id}>
                                {sectionLabelMap.get(sec.id)}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td>
                        <input
                          type="number"
                          min={1}
                          className="m3-input w-24 text-xs"
                          value={r.new_roll_no}
                          disabled={r.action === "graduate"}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRows((prev) => prev.map((item, i) => (i === idx ? { ...item, new_roll_no: val } : item)));
                            setPreview(null);
                          }}
                          placeholder="Auto"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : fromSessionId && fromSectionId ? (
          <div className="mt-4">
            <EmptyBox title="No active students in this section" description="Select a different source session or section to build a promotion batch." />
          </div>
        ) : null}
      </GlassPanel>

      {/* Transfer & Lifecycle Management */}
      {perms.canWrite ? (
        <GlassPanel
          title="Individual Student Transfer & Lifecycle Update"
          subtitle="Record a student transfer, withdrawal, graduation, or alumni transition. To generate an official Transfer Certificate (TC), continue to Documents & Certificates."
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Select Student">
              <select className="m3-input" value={transferStudentId} onChange={(e) => setTransferStudentId(e.target.value)}>
                <option value="">Choose student…</option>
                {allStudents.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.full_name} ({st.admission_no}) — {st.status}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="New Lifecycle Status">
              <select className="m3-input" value={transferStatus} onChange={(e) => setTransferStatus(e.target.value as StudentStatus)}>
                <option value="transferred">Transferred</option>
                <option value="withdrawn">Withdrawn</option>
                <option value="graduated">Graduated</option>
                <option value="alumni">Alumni</option>
                <option value="left">Left</option>
                <option value="active">Re-activate (Active)</option>
              </select>
            </Field>
            <div className="flex items-end">
              <button type="button" onClick={handleTransferStatusUpdate} disabled={busy || !transferStudentId} className="m3-btn m3-btn-primary w-full">
                Update Lifecycle Status
              </button>
            </div>
          </div>
        </GlassPanel>
      ) : null}

      {/* Historical Batches */}
      <GlassPanel title="Promotion Batch History" subtitle="Immutable log of completed section promotion runs.">
        {batches.length === 0 ? (
          <EmptyBox title="No promotion batches recorded" description="Completed promotion batches will appear here with session transitions and timestamps." />
        ) : (
          <div className="m3-table-wrap">
            <table className="m3-table">
              <thead>
                <tr>
                  <th>From Session</th>
                  <th>To Session</th>
                  <th>Source Section</th>
                  <th>Executed</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td className="font-semibold text-[#0A2142]">{sessionMap.get(b.from_session_id) ?? b.from_session_id.slice(0, 8)}</td>
                    <td className="font-semibold text-[#0A2142]">{sessionMap.get(b.to_session_id) ?? b.to_session_id.slice(0, 8)}</td>
                    <td className="text-xs text-slate-600">{sectionLabelMap.get(b.from_section_id) ?? b.from_section_id.slice(0, 8)}</td>
                    <td className="text-xs text-slate-600">
                      <StudentStatusPill status="graduated" /> <span className="ml-1.5">{formatDateShort(b.executed_at)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassPanel>
    </div>
  );
}
