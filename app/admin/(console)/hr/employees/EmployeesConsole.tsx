"use client";

import { useEffect, useMemo, useState } from "react";
import {
  buildHrCsv,
  downloadCsv,
  formatInrFromPaise,
  hrApi,
  parseRupeesToPaise,
  type EmployeeDocumentRecord,
  type EmploymentEventRecord,
  type EmploymentEventType,
  type EmploymentType,
  type HrEmployeeRecord,
  type StaffCategory,
  type StaffMember,
  type StaffStatus,
  type StatutoryPolicyRecord,
  type WorkShiftRecord,
} from "../_lib/api";
import type { HrDirectory } from "../_lib/directory";
import { EmptyState, HrCard, InlineBanner, KpiTile, ModalDialog, StatusBadge } from "../_components/HrUI";

type TabId = "directory" | "org" | "shifts" | "statutory";

function unwrapList<T>(res: unknown, key = "items"): T[] {
  if (Array.isArray(res)) return res as T[];
  if (res && typeof res === "object") {
    const obj = res as Record<string, unknown>;
    if (Array.isArray(obj[key])) return obj[key] as T[];
    if (Array.isArray(obj.staff)) return obj.staff as T[];
    if (Array.isArray(obj.items)) return obj.items as T[];
  }
  return [];
}

function statusTone(status: string): "emerald" | "amber" | "rose" | "slate" {
  if (status === "active") return "emerald";
  if (status === "on_leave") return "amber";
  if (status === "exited") return "rose";
  return "slate";
}

export function EmployeesConsole({ directory }: { directory: HrDirectory }) {
  const [tab, setTab] = useState<TabId>("directory");
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [hrRecords, setHrRecords] = useState<HrEmployeeRecord[]>([]);
  const [shifts, setShifts] = useState<WorkShiftRecord[]>([]);
  const [statutoryPolicies, setStatutoryPolicies] = useState<StatutoryPolicyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [departmentFilter, setDepartmentFilter] = useState<string>("all");

  // Create Staff Modal
  const [showCreateStaff, setShowCreateStaff] = useState(false);
  const [newEmpCode, setNewEmpCode] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newDesignation, setNewDesignation] = useState("");
  const [newDepartment, setNewDepartment] = useState("");
  const [newCategory, setNewCategory] = useState<StaffCategory>("teaching");
  const [newJoiningDate, setNewJoiningDate] = useState(directory.todayYmd);
  const [submitting, setSubmitting] = useState(false);

  // Staff Detail Modal
  const [selectedStaff, setSelectedStaff] = useState<StaffMember | null>(null);
  const [detailTab, setDetailTab] = useState<"profile" | "events" | "documents">("profile");
  const [events, setEvents] = useState<EmploymentEventRecord[]>([]);
  const [documents, setDocuments] = useState<EmployeeDocumentRecord[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  // Profile edit fields
  const [editStatus, setEditStatus] = useState<StaffStatus>("active");
  const [editDesignation, setEditDesignation] = useState("");
  const [editDepartment, setEditDepartment] = useState("");
  const [editCampusCode, setEditCampusCode] = useState("MAIN");
  const [editEmploymentType, setEditEmploymentType] = useState<EmploymentType>("permanent");
  const [editPayGrade, setEditPayGrade] = useState("");
  const [editWorkShiftId, setEditWorkShiftId] = useState("");
  const [editManagerStaffId, setEditManagerStaffId] = useState("");
  const [editConfirmationDate, setEditConfirmationDate] = useState("");
  const [editBankIfsc, setEditBankIfsc] = useState("");
  const [editBankLast4, setEditBankLast4] = useState("");
  const [editPanLast4, setEditPanLast4] = useState("");
  const [editUanRef, setEditUanRef] = useState("");
  const [editEsicRef, setEditEsicRef] = useState("");

  // Event form
  const [eventType, setEventType] = useState<EmploymentEventType>("confirmation");
  const [eventDate, setEventDate] = useState(directory.todayYmd);
  const [eventNote, setEventNote] = useState("");

  // Document form
  const [docType, setDocType] = useState<
    | "offer_letter"
    | "contract"
    | "appointment"
    | "relieving"
    | "id_proof_meta"
    | "qualification"
    | "tax_declaration"
    | "other"
  >("appointment");
  const [docLabel, setDocLabel] = useState("");
  const [docStorageKey, setDocStorageKey] = useState("");

  // Create Shift Modal
  const [showCreateShift, setShowCreateShift] = useState(false);
  const [shiftCode, setShiftCode] = useState("");
  const [shiftName, setShiftName] = useState("");
  const [shiftStart, setShiftStart] = useState("08:00");
  const [shiftEnd, setShiftEnd] = useState("15:30");
  const [shiftBreak, setShiftBreak] = useState("30");
  const [shiftMinFull, setShiftMinFull] = useState("420");
  const [shiftOtThreshold, setShiftOtThreshold] = useState("480");

  // Create Statutory Policy Modal
  const [showCreatePolicy, setShowCreatePolicy] = useState(false);
  const [policyCode, setPolicyCode] = useState("IND-FY26");
  const [policyEffectiveFrom, setPolicyEffectiveFrom] = useState(directory.todayYmd);
  const [epfCapRs, setEpfCapRs] = useState("15000");
  const [epfEmpBps, setEpfEmpBps] = useState("1200");
  const [epfErBps, setEpfErBps] = useState("1200");
  const [esicCeilingRs, setEsicCeilingRs] = useState("21000");
  const [esicEmpBps, setEsicEmpBps] = useState("75");
  const [esicErBps, setEsicErBps] = useState("325");
  const [gratuityMinYears, setGratuityMinYears] = useState("5");
  const [gratuityMaxRs, setGratuityMaxRs] = useState("2000000");

  useEffect(() => {
    let active = true;
    Promise.all([
      hrApi.listStaff(),
      hrApi.listEmployeeRecords().catch(() => ({ items: [] })),
      hrApi.listShifts().catch(() => ({ items: [] })),
      hrApi.listStatutoryPolicies().catch(() => ({ items: [] })),
    ])
      .then(([staffRes, hrRes, shiftsRes, statRes]) => {
        if (!active) return;
        setStaff(unwrapList<StaffMember>(staffRes));
        setHrRecords(unwrapList<HrEmployeeRecord>(hrRes));
        setShifts(unwrapList<WorkShiftRecord>(shiftsRes));
        setStatutoryPolicies(unwrapList<StatutoryPolicyRecord>(statRes));
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load employee directory");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const hrRecordMap = useMemo(() => {
    const map = new Map<string, HrEmployeeRecord>();
    for (const r of hrRecords) {
      map.set(r.staff_id, r);
    }
    return map;
  }, [hrRecords]);

  const shiftMap = useMemo(() => {
    const map = new Map<string, WorkShiftRecord>();
    for (const s of shifts) map.set(s.id, s);
    return map;
  }, [shifts]);

  const staffNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of staff) map.set(s.id, `${s.full_name} (${s.employee_code})`);
    return map;
  }, [staff]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const s of staff) {
      if (s.department?.trim()) set.add(s.department.trim());
    }
    return Array.from(set).sort();
  }, [staff]);

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return staff.filter((s) => {
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      if (categoryFilter !== "all" && s.staff_category !== categoryFilter) return false;
      if (departmentFilter !== "all" && (s.department ?? "") !== departmentFilter) return false;
      if (!q) return true;
      return (
        s.full_name.toLowerCase().includes(q) ||
        s.employee_code.toLowerCase().includes(q) ||
        (s.designation ?? "").toLowerCase().includes(q) ||
        (s.department ?? "").toLowerCase().includes(q) ||
        (s.email ?? "").toLowerCase().includes(q)
      );
    });
  }, [staff, searchQuery, statusFilter, categoryFilter, departmentFilter]);

  const orgGroups = useMemo(() => {
    const grouped = new Map<string, StaffMember[]>();
    for (const s of staff) {
      if (s.status === "exited") continue;
      const dept = s.department?.trim() || "Unassigned Department";
      const list = grouped.get(dept) ?? [];
      list.push(s);
      grouped.set(dept, list);
    }
    return Array.from(grouped.entries()).sort((a, b) => b[1].length - a[1].length);
  }, [staff]);

  const kpis = useMemo(() => {
    const total = staff.length;
    const activeCount = staff.filter((s) => s.status === "active").length;
    const teachingCount = staff.filter((s) => s.staff_category === "teaching" && s.status !== "exited").length;
    const exitedCount = staff.filter((s) => s.status === "exited").length;
    return { total, activeCount, teachingCount, exitedCount };
  }, [staff]);

  function openStaffDetail(member: StaffMember) {
    setSelectedStaff(member);
    setDetailTab("profile");
    const rec = hrRecordMap.get(member.id);
    setEditStatus(member.status);
    setEditDesignation(member.designation ?? "");
    setEditDepartment(member.department ?? "");
    setEditCampusCode(rec?.campus_code ?? "MAIN");
    setEditEmploymentType((rec?.employment_type as EmploymentType) ?? "permanent");
    setEditPayGrade(rec?.pay_grade ?? "");
    setEditWorkShiftId(rec?.work_shift_id ?? "");
    setEditManagerStaffId(rec?.manager_staff_id ?? "");
    setEditConfirmationDate(rec?.confirmation_date ?? "");
    setEditBankIfsc(rec?.bank_ifsc ?? "");
    setEditBankLast4(rec?.bank_account_last4 ?? "");
    setEditPanLast4(rec?.pan_last4 ?? "");
    setEditUanRef(rec?.uan_ref ?? "");
    setEditEsicRef(rec?.esic_ref ?? "");

    setDetailLoading(true);
    Promise.all([
      hrApi.listEmployeeEvents(member.id).catch(() => ({ items: [] })),
      hrApi.listEmployeeDocuments(member.id).catch(() => ({ items: [] })),
    ])
      .then(([evRes, docRes]) => {
        setEvents(unwrapList<EmploymentEventRecord>(evRes));
        setDocuments(unwrapList<EmployeeDocumentRecord>(docRes));
      })
      .finally(() => setDetailLoading(false));
  }

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!newEmpCode.trim() || !newFullName.trim()) {
      setError("Employee code and full name are required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.createStaff({
        employee_code: newEmpCode.trim(),
        full_name: newFullName.trim(),
        email: newEmail.trim() || null,
        phone: newPhone.trim() || null,
        designation: newDesignation.trim() || null,
        department: newDepartment.trim() || null,
        staff_category: newCategory,
        joining_date: newJoiningDate || null,
        status: "active",
      });
      setShowCreateStaff(false);
      setNewEmpCode("");
      setNewFullName("");
      setNewEmail("");
      setNewPhone("");
      setNewDesignation("");
      setNewDepartment("");
      setSuccess("Staff member onboarded successfully.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to onboard staff");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveStaffProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStaff) return;
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.patchStaff(selectedStaff.id, {
        status: editStatus,
        designation: editDesignation.trim() || null,
        department: editDepartment.trim() || null,
      });
      await hrApi.upsertEmployeeRecord({
        staff_id: selectedStaff.id,
        campus_code: editCampusCode.trim() || "MAIN",
        employment_type: editEmploymentType,
        pay_grade: editPayGrade.trim() || null,
        work_shift_id: editWorkShiftId || null,
        manager_staff_id: editManagerStaffId || null,
        confirmation_date: editConfirmationDate || null,
        bank_ifsc: editBankIfsc.trim() || null,
        bank_account_last4: editBankLast4.trim() || null,
        pan_last4: editPanLast4.trim() || null,
        uan_ref: editUanRef.trim() || null,
        esic_ref: editEsicRef.trim() || null,
      });
      setSuccess(`Updated HR profile for ${selectedStaff.full_name}.`);
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save HR profile");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStaff || !eventDate) return;
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.createEmployeeEvent({
        staff_id: selectedStaff.id,
        event_type: eventType,
        effective_date: eventDate,
        details_json: eventNote.trim() ? { note: eventNote.trim() } : {},
      });
      const evRes = await hrApi.listEmployeeEvents(selectedStaff.id);
      setEvents(unwrapList<EmploymentEventRecord>(evRes));
      setEventNote("");
      setSuccess("Lifecycle event recorded.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to record lifecycle event");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStaff || !docLabel.trim() || !docStorageKey.trim()) {
      setError("Document label and private vault storage key are required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.createEmployeeDocument({
        staff_id: selectedStaff.id,
        doc_type: docType,
        label: docLabel.trim(),
        storage_key: docStorageKey.trim(),
      });
      const docRes = await hrApi.listEmployeeDocuments(selectedStaff.id);
      setDocuments(unwrapList<EmployeeDocumentRecord>(docRes));
      setDocLabel("");
      setDocStorageKey("");
      setSuccess("Staff document reference linked to private vault.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to add document");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateShift(e: React.FormEvent) {
    e.preventDefault();
    if (!shiftCode.trim() || !shiftName.trim()) {
      setError("Shift code and name are required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.createShift({
        code: shiftCode.trim().toUpperCase(),
        name: shiftName.trim(),
        start_time: shiftStart,
        end_time: shiftEnd,
        break_minutes: Number(shiftBreak) || 0,
        min_full_day_minutes: Number(shiftMinFull) || 420,
        overtime_threshold_minutes: Number(shiftOtThreshold) || 480,
      });
      setShowCreateShift(false);
      setShiftCode("");
      setShiftName("");
      setSuccess("Work shift created.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create work shift");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateStatutoryPolicy(e: React.FormEvent) {
    e.preventDefault();
    const epfCap = parseRupeesToPaise(epfCapRs);
    const esicCeil = parseRupeesToPaise(esicCeilingRs);
    const gratMax = parseRupeesToPaise(gratuityMaxRs);
    if (epfCap === null || esicCeil === null || gratMax === null) {
      setError("Enter valid non-negative rupee amounts for statutory caps.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.createStatutoryPolicy({
        policy_code: policyCode.trim().toUpperCase(),
        effective_from: policyEffectiveFrom,
        epf_wage_cap_paise: epfCap,
        epf_employee_bps: Number(epfEmpBps) || 1200,
        epf_employer_bps: Number(epfErBps) || 1200,
        esic_gross_ceiling_paise: esicCeil,
        esic_employee_bps: Number(esicEmpBps) || 75,
        esic_employer_bps: Number(esicErBps) || 325,
        gratuity_min_years: Number(gratuityMinYears) || 5,
        gratuity_max_paise: gratMax,
      });
      setShowCreatePolicy(false);
      setSuccess("Statutory policy created.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create statutory policy");
    } finally {
      setSubmitting(false);
    }
  }

  function exportDirectoryCsv() {
    const headers = [
      "Employee Code",
      "Full Name",
      "Category",
      "Department",
      "Designation",
      "Status",
      "Campus",
      "Employment Type",
      "Joining Date",
      "Email",
      "Phone",
    ];
    const rows = filteredStaff.map((s) => {
      const rec = hrRecordMap.get(s.id);
      return [
        s.employee_code,
        s.full_name,
        s.staff_category,
        s.department ?? "",
        s.designation ?? "",
        s.status,
        rec?.campus_code ?? "",
        rec?.employment_type ?? "",
        s.joining_date ?? "",
        s.email ?? "",
        s.phone ?? "",
      ];
    });
    downloadCsv(`hr-directory-${directory.todayYmd}.csv`, buildHrCsv(headers, rows));
  }

  return (
    <div className="space-y-5">
      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {success ? <InlineBanner tone="success" message={success} onDismiss={() => setSuccess(null)} /> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiTile label="Total Staff" value={kpis.total} hint="All staff records" tone="navy" />
        <KpiTile label="Active" value={kpis.activeCount} hint="Currently on rolls" tone="emerald" />
        <KpiTile label="Teaching Faculty" value={kpis.teachingCount} hint="Active teaching staff" tone="gold" />
        <KpiTile label="Exited / Separated" value={kpis.exitedCount} hint="Completed exit" tone="rose" />
      </div>

      <HrCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["directory", "Directory & Profiles"],
                ["org", "Departments & Org"],
                ["shifts", `Work Shifts (${shifts.length})`],
                ["statutory", `Statutory Policies (${statutoryPolicies.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={tab === id ? "hr-btn-primary" : "hr-btn-ghost"}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {tab === "directory" ? (
              <>
                <button type="button" onClick={exportDirectoryCsv} className="hr-btn-ghost">
                  Export CSV
                </button>
                {directory.canManageHr ? (
                  <button
                    type="button"
                    onClick={() => setShowCreateStaff(true)}
                    className="hr-btn-gold"
                  >
                    + Onboard Staff
                  </button>
                ) : null}
              </>
            ) : null}
            {tab === "shifts" && directory.canManageHr ? (
              <button type="button" onClick={() => setShowCreateShift(true)} className="hr-btn-gold">
                + Add Work Shift
              </button>
            ) : null}
            {tab === "statutory" && directory.canManageHr ? (
              <button type="button" onClick={() => setShowCreatePolicy(true)} className="hr-btn-gold">
                + New Statutory Policy
              </button>
            ) : null}
          </div>
        </div>
      </HrCard>

      {tab === "directory" ? (
        <HrCard className="p-5">
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
            <input
              type="search"
              className="hr-input"
              placeholder="Search name, code, email, role..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <select
              className="hr-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="on_leave">On Leave</option>
              <option value="exited">Exited</option>
            </select>
            <select
              className="hr-select"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="all">All Categories</option>
              <option value="teaching">Teaching</option>
              <option value="non_teaching">Non-Teaching</option>
              <option value="admin">Admin</option>
            </select>
            <select
              className="hr-select"
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
            >
              <option value="all">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">Loading staff directory...</p>
          ) : filteredStaff.length === 0 ? (
            <EmptyState
              title="No matching staff members"
              description="Adjust your search or filters, or onboard a new employee."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Employee</th>
                    <th>Department / Role</th>
                    <th>Category</th>
                    <th>Campus & Shift</th>
                    <th>Status</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStaff.map((s) => {
                    const rec = hrRecordMap.get(s.id);
                    const shift = rec?.work_shift_id ? shiftMap.get(rec.work_shift_id) : undefined;
                    return (
                      <tr key={s.id}>
                        <td className="font-mono text-xs font-semibold text-[#0f1e3c]">
                          {s.employee_code}
                        </td>
                        <td>
                          <div className="font-semibold text-slate-900">{s.full_name}</div>
                          <div className="text-xs text-slate-500">{s.email ?? s.phone ?? "—"}</div>
                        </td>
                        <td>
                          <div className="font-medium text-slate-800">{s.designation ?? "—"}</div>
                          <div className="text-xs text-slate-500">{s.department ?? "Unassigned"}</div>
                        </td>
                        <td>
                          <StatusBadge tone="navy">{s.staff_category.replace("_", " ")}</StatusBadge>
                        </td>
                        <td>
                          <div className="text-xs font-medium text-slate-700">
                            {rec?.campus_code ?? "MAIN"} · {rec?.employment_type ?? "permanent"}
                          </div>
                          <div className="text-xs text-slate-500">
                            {shift ? `${shift.name} (${shift.start_time}–${shift.end_time})` : "Default shift"}
                          </div>
                        </td>
                        <td>
                          <StatusBadge tone={statusTone(s.status)}>{s.status.replace("_", " ")}</StatusBadge>
                        </td>
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() => openStaffDetail(s)}
                            className="hr-btn-ghost text-xs"
                          >
                            Inspect / Manage
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </HrCard>
      ) : null}

      {tab === "org" ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {orgGroups.length === 0 ? (
            <HrCard className="p-6 md:col-span-2">
              <EmptyState
                title="No active departments"
                description="Assign departments to staff members to view organizational structure."
              />
            </HrCard>
          ) : (
            orgGroups.map(([dept, members]) => (
              <HrCard key={dept} className="p-5">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-base font-bold text-[#0f1e3c]">{dept}</h3>
                  <StatusBadge tone="gold">{members.length} staff</StatusBadge>
                </div>
                <div className="space-y-2">
                  {members.map((m) => {
                    const rec = hrRecordMap.get(m.id);
                    const mgr = rec?.manager_staff_id ? staffNameMap.get(rec.manager_staff_id) : null;
                    return (
                      <div
                        key={m.id}
                        className="flex items-center justify-between rounded-xl border border-slate-100 bg-white/75 px-3 py-2 text-sm"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">
                            {m.full_name}{" "}
                            <span className="font-mono text-xs text-slate-500">({m.employee_code})</span>
                          </p>
                          <p className="text-xs text-slate-500">
                            {m.designation ?? "Staff"} {mgr ? `· Reports to ${mgr}` : ""}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openStaffDetail(m)}
                          className="text-xs font-semibold text-[#9c7216] hover:underline"
                        >
                          Profile
                        </button>
                      </div>
                    );
                  })}
                </div>
              </HrCard>
            ))
          )}
        </div>
      ) : null}

      {tab === "shifts" ? (
        <HrCard className="p-5">
          {shifts.length === 0 ? (
            <EmptyState
              title="No work shifts configured"
              description="Define standard morning, full-day, or administrative shifts to assign to staff."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Shift Name</th>
                    <th>Timings</th>
                    <th>Break</th>
                    <th>Min Full Day</th>
                    <th>OT Threshold</th>
                  </tr>
                </thead>
                <tbody>
                  {shifts.map((sh) => (
                    <tr key={sh.id}>
                      <td className="font-mono text-xs font-bold text-[#0f1e3c]">{sh.code}</td>
                      <td className="font-semibold text-slate-900">{sh.name}</td>
                      <td>
                        {sh.start_time} – {sh.end_time}
                      </td>
                      <td>{sh.break_minutes} min</td>
                      <td>{sh.min_full_day_minutes} min</td>
                      <td>{sh.overtime_threshold_minutes} min</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </HrCard>
      ) : null}

      {tab === "statutory" ? (
        <HrCard className="p-5">
          {statutoryPolicies.length === 0 ? (
            <EmptyState
              title="No statutory policies configured"
              description="Configure EPF wage caps, ESIC ceilings, and gratuity limits for compliant payroll runs."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Policy Code</th>
                    <th>Effective From</th>
                    <th>EPF Cap & Rates</th>
                    <th>ESIC Ceiling & Rates</th>
                    <th>Gratuity Rules</th>
                  </tr>
                </thead>
                <tbody>
                  {statutoryPolicies.map((p) => (
                    <tr key={p.id}>
                      <td className="font-mono text-xs font-bold text-[#0f1e3c]">{p.policy_code}</td>
                      <td>{p.effective_from}</td>
                      <td>
                        Cap {formatInrFromPaise(p.epf_wage_cap_paise)} · Emp{" "}
                        {(p.epf_employee_bps / 100).toFixed(2)}% / Er {(p.epf_employer_bps / 100).toFixed(2)}%
                      </td>
                      <td>
                        Ceiling {formatInrFromPaise(p.esic_gross_ceiling_paise)} · Emp{" "}
                        {(p.esic_employee_bps / 100).toFixed(2)}% / Er{" "}
                        {(p.esic_employer_bps / 100).toFixed(2)}%
                      </td>
                      <td>
                        Min {p.gratuity_min_years} yrs · Max {formatInrFromPaise(p.gratuity_max_paise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </HrCard>
      ) : null}

      {/* Onboard Staff Modal */}
      <ModalDialog
        open={showCreateStaff}
        title="Onboard New Staff Member"
        subtitle="Creates a staff directory record. You can attach shift, contract, and bank details afterward."
        onClose={() => setShowCreateStaff(false)}
      >
        <form onSubmit={handleCreateStaff} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Employee Code *</label>
              <input
                className="hr-input"
                placeholder="e.g. EMP-2026-014"
                value={newEmpCode}
                onChange={(e) => setNewEmpCode(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Full Name *</label>
              <input
                className="hr-input"
                placeholder="Full legal name"
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Email</label>
              <input
                type="email"
                className="hr-input"
                placeholder="staff@school.edu.in"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Phone</label>
              <input
                className="hr-input"
                placeholder="+91..."
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Department</label>
              <input
                className="hr-input"
                placeholder="Mathematics, Science, Accounts..."
                value={newDepartment}
                onChange={(e) => setNewDepartment(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Designation</label>
              <input
                className="hr-input"
                placeholder="PGT Physics, Office Manager..."
                value={newDesignation}
                onChange={(e) => setNewDesignation(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Staff Category</label>
              <select
                className="hr-select"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as StaffCategory)}
              >
                <option value="teaching">Teaching</option>
                <option value="non_teaching">Non-Teaching</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Joining Date</label>
              <input
                type="date"
                className="hr-input"
                value={newJoiningDate}
                onChange={(e) => setNewJoiningDate(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowCreateStaff(false)} className="hr-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="hr-btn-primary">
              {submitting ? "Onboarding..." : "Onboard Staff"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Staff Detail / Lifecycle / Documents Modal */}
      <ModalDialog
        open={Boolean(selectedStaff)}
        title={selectedStaff ? `${selectedStaff.full_name} (${selectedStaff.employee_code})` : ""}
        subtitle="Manage employment contract, campus & shift assignment, service history, and private vault documents."
        onClose={() => setSelectedStaff(null)}
      >
        {selectedStaff ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["profile", "Profile & Assignment"],
                  ["events", `Service History (${events.length})`],
                  ["documents", `Vault Documents (${documents.length})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setDetailTab(id)}
                  className={detailTab === id ? "hr-btn-primary text-xs" : "hr-btn-ghost text-xs"}
                >
                  {label}
                </button>
              ))}
            </div>

            {detailTab === "profile" ? (
              <form onSubmit={handleSaveStaffProfile} className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Lifecycle Status</label>
                    <select
                      className="hr-select"
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as StaffStatus)}
                      disabled={!directory.canManageHr}
                    >
                      <option value="active">Active</option>
                      <option value="on_leave">On Leave</option>
                      <option value="exited">Exited</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Employment Type</label>
                    <select
                      className="hr-select"
                      value={editEmploymentType}
                      onChange={(e) => setEditEmploymentType(e.target.value as EmploymentType)}
                      disabled={!directory.canManageHr}
                    >
                      <option value="permanent">Permanent</option>
                      <option value="probation">Probation</option>
                      <option value="contract">Contract</option>
                      <option value="part_time">Part Time</option>
                      <option value="visiting">Visiting</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Department</label>
                    <input
                      className="hr-input"
                      value={editDepartment}
                      onChange={(e) => setEditDepartment(e.target.value)}
                      disabled={!directory.canManageHr}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Designation</label>
                    <input
                      className="hr-input"
                      value={editDesignation}
                      onChange={(e) => setEditDesignation(e.target.value)}
                      disabled={!directory.canManageHr}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Campus Code</label>
                    <input
                      className="hr-input"
                      value={editCampusCode}
                      onChange={(e) => setEditCampusCode(e.target.value)}
                      disabled={!directory.canManageHr}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Pay Grade</label>
                    <input
                      className="hr-input"
                      placeholder="e.g. L4 / PGT-II"
                      value={editPayGrade}
                      onChange={(e) => setEditPayGrade(e.target.value)}
                      disabled={!directory.canManageHr}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Work Shift</label>
                    <select
                      className="hr-select"
                      value={editWorkShiftId}
                      onChange={(e) => setEditWorkShiftId(e.target.value)}
                      disabled={!directory.canManageHr}
                    >
                      <option value="">Default Shift</option>
                      {shifts.map((sh) => (
                        <option key={sh.id} value={sh.id}>
                          {sh.code} — {sh.name} ({sh.start_time}–{sh.end_time})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Reporting Manager</label>
                    <select
                      className="hr-select"
                      value={editManagerStaffId}
                      onChange={(e) => setEditManagerStaffId(e.target.value)}
                      disabled={!directory.canManageHr}
                    >
                      <option value="">None</option>
                      {staff
                        .filter((s) => s.id !== selectedStaff.id && s.status !== "exited")
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.full_name} ({s.employee_code})
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Confirmation Date</label>
                    <input
                      type="date"
                      className="hr-input"
                      value={editConfirmationDate}
                      onChange={(e) => setEditConfirmationDate(e.target.value)}
                      disabled={!directory.canManageHr}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Bank IFSC</label>
                    <input
                      className="hr-input"
                      placeholder="SBIN0001234"
                      value={editBankIfsc}
                      onChange={(e) => setEditBankIfsc(e.target.value)}
                      disabled={!directory.canManageHr}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Bank Account (Last 4)</label>
                    <input
                      className="hr-input"
                      maxLength={4}
                      placeholder="1234"
                      value={editBankLast4}
                      onChange={(e) => setEditBankLast4(e.target.value)}
                      disabled={!directory.canManageHr}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">PAN (Last 4)</label>
                    <input
                      className="hr-input"
                      maxLength={4}
                      placeholder="999Z"
                      value={editPanLast4}
                      onChange={(e) => setEditPanLast4(e.target.value)}
                      disabled={!directory.canManageHr}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">UAN Reference</label>
                    <input
                      className="hr-input"
                      value={editUanRef}
                      onChange={(e) => setEditUanRef(e.target.value)}
                      disabled={!directory.canManageHr}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">ESIC Reference</label>
                    <input
                      className="hr-input"
                      value={editEsicRef}
                      onChange={(e) => setEditEsicRef(e.target.value)}
                      disabled={!directory.canManageHr}
                    />
                  </div>
                </div>
                {directory.canManageHr ? (
                  <div className="flex justify-end gap-2 pt-2">
                    <button type="submit" disabled={submitting} className="hr-btn-primary">
                      {submitting ? "Saving..." : "Save HR Profile"}
                    </button>
                  </div>
                ) : null}
              </form>
            ) : null}

            {detailTab === "events" ? (
              <div className="space-y-4">
                {directory.canManageHr ? (
                  <form onSubmit={handleAddEvent} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3 sm:grid-cols-3">
                    <select
                      className="hr-select"
                      value={eventType}
                      onChange={(e) => setEventType(e.target.value as EmploymentEventType)}
                    >
                      <option value="joining">Joining</option>
                      <option value="confirmation">Confirmation</option>
                      <option value="transfer">Transfer</option>
                      <option value="promotion">Promotion</option>
                      <option value="salary_revision">Salary Revision</option>
                      <option value="suspension">Suspension</option>
                      <option value="resignation">Resignation</option>
                      <option value="separation">Separation</option>
                      <option value="retirement">Retirement</option>
                    </select>
                    <input
                      type="date"
                      className="hr-input"
                      value={eventDate}
                      onChange={(e) => setEventDate(e.target.value)}
                      required
                    />
                    <button type="submit" disabled={submitting} className="hr-btn-primary">
                      Record Event
                    </button>
                    <input
                      className="hr-input sm:col-span-3"
                      placeholder="Optional note (e.g., Transferred to Senior Wing / Promoted to HOD)"
                      value={eventNote}
                      onChange={(e) => setEventNote(e.target.value)}
                    />
                  </form>
                ) : null}

                {detailLoading ? (
                  <p className="text-sm text-slate-500">Loading service history...</p>
                ) : events.length === 0 ? (
                  <EmptyState
                    title="No service events recorded"
                    description="Record joining, confirmation, transfer, promotion, or exit milestones here."
                  />
                ) : (
                  <div className="space-y-2">
                    {events.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-start justify-between rounded-xl border border-slate-100 bg-white px-3 py-2.5 text-sm"
                      >
                        <div>
                          <StatusBadge tone="navy">{String(ev.event_type).replace("_", " ")}</StatusBadge>
                          {ev.details_json && typeof ev.details_json.note === "string" ? (
                            <p className="mt-1 text-xs text-slate-600">{ev.details_json.note}</p>
                          ) : null}
                        </div>
                        <span className="font-mono text-xs text-slate-500">{ev.effective_date}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            {detailTab === "documents" ? (
              <div className="space-y-4">
                {directory.canManageHr ? (
                  <form onSubmit={handleAddDocument} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3 sm:grid-cols-2">
                    <select
                      className="hr-select"
                      value={docType}
                      onChange={(e) => setDocType(e.target.value as typeof docType)}
                    >
                      <option value="offer_letter">Offer Letter</option>
                      <option value="contract">Employment Contract</option>
                      <option value="appointment">Appointment Letter</option>
                      <option value="relieving">Relieving Certificate</option>
                      <option value="id_proof_meta">ID Proof Metadata</option>
                      <option value="qualification">Qualification Certificate</option>
                      <option value="tax_declaration">Tax Declaration</option>
                      <option value="other">Other</option>
                    </select>
                    <input
                      className="hr-input"
                      placeholder="Document label (e.g. M.Ed Degree Certificate)"
                      value={docLabel}
                      onChange={(e) => setDocLabel(e.target.value)}
                      required
                    />
                    <input
                      className="hr-input sm:col-span-2"
                      placeholder="M25 Private Vault storage key (e.g. vault/hr/staff-01/appointment.pdf)"
                      value={docStorageKey}
                      onChange={(e) => setDocStorageKey(e.target.value)}
                      required
                    />
                    <div className="sm:col-span-2 flex justify-end">
                      <button type="submit" disabled={submitting} className="hr-btn-primary">
                        Link Vault Document
                      </button>
                    </div>
                  </form>
                ) : null}

                {detailLoading ? (
                  <p className="text-sm text-slate-500">Loading documents...</p>
                ) : documents.length === 0 ? (
                  <EmptyState
                    title="No documents linked"
                    description="Link appointment letters, contracts, and certificates stored in the M25 private vault."
                  />
                ) : (
                  <div className="space-y-2">
                    {documents.map((doc) => (
                      <div
                        key={doc.id}
                        className="flex items-center justify-between rounded-xl border border-slate-100 bg-white px-3 py-2.5 text-sm"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">{doc.label}</p>
                          <p className="font-mono text-xs text-slate-500">{doc.storage_key}</p>
                        </div>
                        <StatusBadge tone="gold">{doc.doc_type.replace("_", " ")}</StatusBadge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        ) : null}
      </ModalDialog>

      {/* Add Work Shift Modal */}
      <ModalDialog
        open={showCreateShift}
        title="Add Work Shift"
        subtitle="Define daily shift timings and full-day/overtime thresholds."
        onClose={() => setShowCreateShift(false)}
      >
        <form onSubmit={handleCreateShift} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Shift Code *</label>
              <input
                className="hr-input"
                placeholder="MORN-01"
                value={shiftCode}
                onChange={(e) => setShiftCode(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Shift Name *</label>
              <input
                className="hr-input"
                placeholder="Regular School Shift"
                value={shiftName}
                onChange={(e) => setShiftName(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Start Time</label>
              <input
                type="time"
                className="hr-input"
                value={shiftStart}
                onChange={(e) => setShiftStart(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">End Time</label>
              <input
                type="time"
                className="hr-input"
                value={shiftEnd}
                onChange={(e) => setShiftEnd(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Break Minutes</label>
              <input
                type="number"
                className="hr-input"
                value={shiftBreak}
                onChange={(e) => setShiftBreak(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Min Full Day (min)</label>
              <input
                type="number"
                className="hr-input"
                value={shiftMinFull}
                onChange={(e) => setShiftMinFull(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Overtime Threshold (min)</label>
              <input
                type="number"
                className="hr-input"
                value={shiftOtThreshold}
                onChange={(e) => setShiftOtThreshold(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowCreateShift(false)} className="hr-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="hr-btn-primary">
              Create Shift
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Create Statutory Policy Modal */}
      <ModalDialog
        open={showCreatePolicy}
        title="Create Statutory Policy (EPF / ESIC / Gratuity)"
        subtitle="Rates are entered in basis points (e.g. 1200 bps = 12.00%, 75 bps = 0.75%)."
        onClose={() => setShowCreatePolicy(false)}
      >
        <form onSubmit={handleCreateStatutoryPolicy} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Policy Code *</label>
              <input
                className="hr-input"
                value={policyCode}
                onChange={(e) => setPolicyCode(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Effective From *</label>
              <input
                type="date"
                className="hr-input"
                value={policyEffectiveFrom}
                onChange={(e) => setPolicyEffectiveFrom(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">EPF Wage Cap (INR)</label>
              <input
                className="hr-input"
                value={epfCapRs}
                onChange={(e) => setEpfCapRs(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">EPF Emp / Er (bps)</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  className="hr-input"
                  value={epfEmpBps}
                  onChange={(e) => setEpfEmpBps(e.target.value)}
                />
                <input
                  type="number"
                  className="hr-input"
                  value={epfErBps}
                  onChange={(e) => setEpfErBps(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">ESIC Gross Ceiling (INR)</label>
              <input
                className="hr-input"
                value={esicCeilingRs}
                onChange={(e) => setEsicCeilingRs(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">ESIC Emp / Er (bps)</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  className="hr-input"
                  value={esicEmpBps}
                  onChange={(e) => setEsicEmpBps(e.target.value)}
                />
                <input
                  type="number"
                  className="hr-input"
                  value={esicErBps}
                  onChange={(e) => setEsicErBps(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Gratuity Min Years</label>
              <input
                type="number"
                className="hr-input"
                value={gratuityMinYears}
                onChange={(e) => setGratuityMinYears(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Gratuity Max (INR)</label>
              <input
                className="hr-input"
                value={gratuityMaxRs}
                onChange={(e) => setGratuityMaxRs(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowCreatePolicy(false)} className="hr-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="hr-btn-primary">
              Save Policy
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
