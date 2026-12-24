import { ZodError } from "zod";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import type { Paged } from "../common";
import type { Actor, AcademicsService } from "../academics/service";
import type { StaffService } from "../staff/service";
import type { SisService } from "../sis/service";
import { CsvError, parseCsv, toCsv, toRecords } from "./csv";

export const IMPORT_ENTITIES = ["students", "staff", "classes_sections"] as const;
export type ImportEntity = (typeof IMPORT_ENTITIES)[number];

export interface RowError { row: number; field?: string; message: string }
export interface ImportResult { job: Record<string, unknown> | null; total: number; succeeded: number; failed: number; errors: RowError[]; dry_run: boolean }

const REQUIRED: Record<ImportEntity, readonly string[]> = {
  students: ["admission_no", "full_name", "class_code", "section", "guardian_name", "guardian_phone"],
  staff: ["employee_code", "full_name"],
  classes_sections: ["class_code", "class_name"],
};

const STUDENT_EXPORT = ["admission_no", "full_name", "class", "section", "roll_no", "dob", "gender", "category", "rte_beneficiary", "pen_number", "apaar_status", "status", "admission_date"] as const;
const STAFF_EXPORT = ["employee_code", "full_name", "email", "phone", "designation", "department", "staff_category", "joining_date", "status"] as const;

const nul = (v: string | undefined) => (v === undefined || v === "" ? undefined : v);
const bool = (v: string | undefined) => (v === undefined || v === "" ? undefined : ["1", "true", "yes", "y"].includes(v.toLowerCase()) ? true : ["0", "false", "no", "n"].includes(v.toLowerCase()) ? false : (() => { throw new Error(`"${v}" is not yes/no`); })());
const lc = (v: string | undefined) => nul(v)?.toLowerCase();

function explain(e: unknown): RowError[] {
  if (e instanceof ZodError) return e.issues.map((i) => ({ row: 0, field: i.path.join(".") || undefined, message: i.message }));
  if (e instanceof RpcError) {
    const m = e.code === "23505" ? "duplicate value (already exists in this school)" : e.code === "23514" || e.code === "22023" ? "value not allowed" : e.code === "P0404" ? "referenced record not found" : "could not be saved";
    return [{ row: 0, message: m }];
  }
  return [{ row: 0, message: e instanceof Error ? e.message : "invalid row" }];
}

export function createBulkImportService(deps: { db: Rpc; academics: AcademicsService; sis: SisService; staff: StaffService }) {
  const { db, academics, sis, staff } = deps;

  async function structure(tenantId: string) {
    const [classes, sections, sessions] = await Promise.all([academics.listAll(tenantId, "class"), academics.listAll(tenantId, "section"), academics.listAll(tenantId, "session")]);
    const classByCode = new Map(classes.map((c) => [String(c.code).toLowerCase(), c]));
    const classById = new Map(classes.map((c) => [String(c.id), c]));
    const sectionKey = (classId: string, name: string) => `${classId}|${name.toLowerCase()}`;
    const sectionByKey = new Map(sections.map((s) => [sectionKey(String(s.class_id), String(s.name)), s]));
    return { classes, classByCode, classById, sectionByKey, sectionKey, sessions, active: sessions.find((s) => s.is_active) };
  }
  type Structure = Awaited<ReturnType<typeof structure>>;

  function studentPayload(d: Record<string, string>, st: Structure) {
    const cls = st.classByCode.get(d.class_code!.toLowerCase());
    if (!cls) throw new Error(`class_code "${d.class_code}" does not exist`);
    const sec = st.sectionByKey.get(st.sectionKey(String(cls.id), d.section!));
    if (!sec) throw new Error(`section "${d.section}" does not exist in ${d.class_code}`);
    const session = nul(d.academic_session) ? st.sessions.find((s) => String(s.name) === d.academic_session) : st.active;
    if (!session) throw new Error(nul(d.academic_session) ? `academic_session "${d.academic_session}" does not exist` : "no active academic session; activate one or add an academic_session column");
    const apaar = lc(d.apaar_status);
    return {
      student: {
        admission_no: d.admission_no, full_name: d.full_name, dob: nul(d.dob) ?? null, gender: lc(d.gender) ?? null, category: lc(d.category) ?? null,
        blood_group: nul(d.blood_group)?.toUpperCase() ?? null, rte_beneficiary: bool(d.rte_beneficiary) ?? false, pen_number: nul(d.pen_number) ?? null,
        apaar_status: apaar ?? "not_attempted", admission_date: nul(d.admission_date) ?? null,
      },
      guardian: { full_name: d.guardian_name, phone: d.guardian_phone, email: nul(d.guardian_email), relationship: lc(d.guardian_relationship) ?? "other" },
      enrollment: { academic_session_id: session.id, section_id: sec.id, roll_no: nul(d.roll_no) ? Number(d.roll_no) : null },
    };
  }

  const staffPayload = (d: Record<string, string>) => ({
    employee_code: d.employee_code, full_name: d.full_name, email: nul(d.email) ?? null, phone: nul(d.phone) ?? null, designation: nul(d.designation) ?? null,
    department: nul(d.department) ?? null, staff_category: lc(d.staff_category) ?? "teaching", joining_date: nul(d.joining_date) ?? null,
  });

  /** Only the columns the file actually fills in: an empty cell never wipes stored data, and apaar_id is never touched. */
  const studentPatchFrom = (d: Record<string, string>) => Object.fromEntries(Object.entries({
    full_name: nul(d.full_name), dob: nul(d.dob), gender: lc(d.gender), category: lc(d.category), blood_group: nul(d.blood_group)?.toUpperCase(),
    rte_beneficiary: bool(d.rte_beneficiary), pen_number: nul(d.pen_number), apaar_status: lc(d.apaar_status), admission_date: nul(d.admission_date),
  }).filter(([, v]) => v !== undefined));
  const staffPatchFrom = (d: Record<string, string>) => Object.fromEntries(Object.entries({
    employee_code: d.employee_code, full_name: nul(d.full_name), email: nul(d.email), phone: nul(d.phone), designation: nul(d.designation),
    department: nul(d.department), staff_category: lc(d.staff_category), joining_date: nul(d.joining_date),
  }).filter(([, v]) => v !== undefined));

  /** Validates (and, unless dryRun, applies) a CSV. Rows succeed or fail individually; the job ledger keeps the counts and a per-row error report. */
  async function run(a: Actor, entity: ImportEntity, csv: string, opts: { dryRun?: boolean } = {}): Promise<ImportResult> {
    const dryRun = opts.dryRun ?? false;
    let parsed;
    try { parsed = toRecords(parseCsv(csv), REQUIRED[entity]); }
    catch (e) { if (e instanceof CsvError) throw e; throw new CsvError("could not read the CSV"); }
    const errors: RowError[] = [];
    let ok = 0;
    const st = entity === "students" || entity === "classes_sections" ? await structure(a.tenantId) : null;
    // Idempotent re-uploads: rows whose admission_no / employee_code already exist update that record instead of failing.
    const existing = new Map<string, string>();
    if (entity === "students") for (const r of await exportAll((offset) => sis.listStudents(a.tenantId, {}, { limit: 200, offset }))) existing.set(String(r.admission_no).toLowerCase(), String(r.id));
    if (entity === "staff") for (const r of await exportAll((offset) => staff.list(a.tenantId, {}, { limit: 200, offset }))) existing.set(String(r.employee_code).toLowerCase(), String(r.id));
    const seen = new Set<string>();
    const uniqueKey = entity === "students" ? "admission_no" : entity === "staff" ? "employee_code" : "";

    for (const { line, data } of parsed.records) {
      try {
        if (uniqueKey) {
          const k = (data[uniqueKey] ?? "").toLowerCase();
          if (seen.has(k)) throw new Error(`${uniqueKey} "${data[uniqueKey]}" appears twice in this file`);
          seen.add(k);
        }
        if (entity === "students") {
          const payload = studentPayload(data, st!);
          const id = existing.get(data.admission_no!.toLowerCase());
          if (id) {
            // An existing admission number is an update, so the uploader must be allowed to act on that student's campus.
            if ((await call<boolean>(db, "sis_student_in_scope_v1", { p_tenant_id: a.tenantId, p_actor_id: a.userId, p_student_id: id })) !== true)
              throw new Error(`admission_no "${data.admission_no}" belongs to a record outside your campuses`);
            const patch = studentPatchFrom(data);
            const { studentPatch, enrollmentInput } = await import("../sis/schemas");
            studentPatch.parse(patch); enrollmentInput.parse({ ...payload.enrollment, roll_no: payload.enrollment.roll_no });
            if (!dryRun) { await sis.updateStudent(a, id, patch); await sis.enroll(a, id, payload.enrollment); }
          } else if (dryRun) (await import("../sis/schemas")).studentCreate.parse(payload);
          else await sis.createStudent(a, payload);
        } else if (entity === "staff") {
          const id = existing.get(data.employee_code!.toLowerCase());
          if (id) {
            const patch = Object.fromEntries(Object.entries(staffPatchFrom(data)).filter(([k]) => k !== "employee_code"));
            (await import("../staff/schemas")).staffPatch.parse(patch);
            if (!dryRun) await staff.update(a, id, patch);
          } else if (dryRun) (await import("../staff/schemas")).staffCreate.parse(staffPayload(data));
          else await staff.create(a, staffPayload(data));
        } else {
          await classSection(a, data, st!, dryRun);
        }
        ok++;
      } catch (e) {
        for (const err of explain(e)) errors.push({ ...err, row: line });
      }
    }
    const total = parsed.records.length;
    const failed = total - ok;
    const status = dryRun ? "validated" : total > 0 && ok === 0 ? "failed" : "completed";
    const job = await call<Record<string, unknown>>(db, "bulk_import_record", {
      p_tenant_id: a.tenantId, p_actor: a.userId, p_entity: entity, p_status: status, p_total: total, p_ok: ok, p_failed: failed, p_errors: errors.slice(0, 500),
    });
    return { job, total, succeeded: ok, failed, errors, dry_run: dryRun };
  }

  /** Find-or-create wing, class and (optionally) section for one row; running the same file twice changes nothing. */
  async function classSection(a: Actor, d: Record<string, string>, st: Structure, dryRun: boolean) {
    const code = d.class_code!;
    let cls = st.classByCode.get(code.toLowerCase());
    if (!cls) {
      if (dryRun) {
        (await import("../academics/schemas")).ACADEMIC_KINDS.class.create.parse({ name: d.class_name, code, sort_order: nul(d.sort_order) ? Number(d.sort_order) : 0 });
        if (nul(d.section_name)) (await import("../academics/schemas")).ACADEMIC_KINDS.section.create.parse({ class_id: "00000000-0000-4000-8000-000000000000", name: d.section_name, capacity: nul(d.capacity) ? Number(d.capacity) : null });
        return;
      }
      let wingId: string | null = null;
      if (nul(d.wing)) {
        const wings = await academics.listAll(a.tenantId, "wing");
        const w = wings.find((x) => String(x.name).toLowerCase() === d.wing!.toLowerCase()) ?? (await academics.create(a, "wing", { name: d.wing }));
        wingId = String(w.id);
      }
      cls = await academics.create(a, "class", { wing_id: wingId, name: d.class_name, code, sort_order: nul(d.sort_order) ? Number(d.sort_order) : 0 });
      st.classByCode.set(code.toLowerCase(), cls);
    }
    if (nul(d.section_name) && !dryRun) {
      const key = st.sectionKey(String(cls.id), d.section_name!);
      if (!st.sectionByKey.has(key)) {
        const sec = await academics.create(a, "section", { class_id: cls.id, name: d.section_name, capacity: nul(d.capacity) ? Number(d.capacity) : null });
        st.sectionByKey.set(key, sec);
      }
    }
  }

  async function exportAll(fetchPage: (offset: number) => Promise<Paged<Record<string, unknown>>>) {
    const out: Record<string, unknown>[] = [];
    for (let offset = 0; offset < 50_000; offset += 200) {
      const r = await fetchPage(offset);
      out.push(...r.items);
      if (out.length >= r.total || r.items.length === 0) break;
    }
    return out;
  }

  return {
    run,
    templateHeaders: (entity: ImportEntity): string[] =>
      entity === "students" ? [...REQUIRED.students, "dob", "gender", "category", "blood_group", "rte_beneficiary", "pen_number", "apaar_status", "roll_no", "academic_session", "guardian_email", "guardian_relationship", "admission_date"]
      : entity === "staff" ? [...REQUIRED.staff, "email", "phone", "designation", "department", "staff_category", "joining_date"]
      : [...REQUIRED.classes_sections, "wing", "section_name", "capacity", "sort_order"],
    async exportStudents(tenantId: string, actorUserId: string, filters: unknown, scope: { assignedToUser?: string } = {}): Promise<string> {
      const items = await exportAll((offset) => sis.listStudentsFor(tenantId, actorUserId, filters, { limit: 200, offset }, scope));
      return toCsv(STUDENT_EXPORT, items.map((s) => {
        const e = (s.enrollment ?? {}) as Record<string, unknown>;
        return [s.admission_no, s.full_name, s.class_label, s.section, e.roll_no, s.dob, s.gender, s.category, s.rte_beneficiary ? "yes" : "no", s.pen_number, s.apaar_status, s.status, s.admission_date];
      }));
    },
    async exportStaff(tenantId: string, filters: unknown): Promise<string> {
      const items = await exportAll((offset) => staff.list(tenantId, filters, { limit: 200, offset }));
      return toCsv(STAFF_EXPORT, items.map((s) => STAFF_EXPORT.map((k) => s[k])));
    },
    getJob: (tenantId: string, id: string) => call<Record<string, unknown> | null>(db, "bulk_import_get", { p_tenant_id: tenantId, p_job_id: id }),
    listJobs: (tenantId: string, page = { limit: 50, offset: 0 }) => call<Paged<Record<string, unknown>>>(db, "bulk_import_list", { p_tenant_id: tenantId, p_limit: page.limit, p_offset: page.offset }),
  };
}
export type BulkImportService = ReturnType<typeof createBulkImportService>;
