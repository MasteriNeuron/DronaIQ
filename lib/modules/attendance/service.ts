import { call, type Rpc } from "@/lib/db/rpc";
import type { Paged } from "../common";
import type { TenantContext } from "@/lib/auth/rbac";
import { ApiError } from "@/lib/api/errors";
import {
  chronicQuery, dateQuery, monthQuery, mappingInput, markInput, pulseQuery, reconcileInput, staffListQuery, staffMarkInput,
} from "./schemas";
import { assertStudentsInCampusScope, rowsInCampus } from "../campus-scope";

type Row = Record<string, unknown>;
type Ctx = Pick<TenantContext, "tenantId" | "userId" | "role">;

/** The school's calendar day (IST) for an instant. All timestamps are stored in UTC; attendance days are IST days. */
export const istDate = (now: Date) => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);

export function createAttendanceService(db: Rpc, opts: { now?: () => Date } = {}) {
  const now = opts.now ?? (() => new Date());
  const today = () => istDate(now());

  async function assertSectionAccess(c: Ctx, sectionId: string) {
    const ok = await call<boolean>(db, "attendance_can_access_section", { p_tenant_id: c.tenantId, p_user_id: c.userId, p_role: c.role, p_section_id: sectionId });
    if (!ok) throw new ApiError(403, "forbidden");
  }

  return {
    /** Atomic batch roll-call. Role rules (teacher assignment, locked sessions, audited override) are enforced inside the RPC. */
    async mark(c: Ctx, input: unknown) {
      const m = markInput.parse(input);
      if (m.attendance_date > today()) throw new ApiError(422, "future_date", "attendance cannot be marked for a future date");
      // an admin or principal limited to some campuses may not write attendance for a student outside them
      if (c.role !== "teacher") await assertStudentsInCampusScope(db as never, c, m.records.map((r) => r.student_id));
      return call<{ attendance_session_id: string; status: string; records_upserted: number; events_emitted: number }>(db, "attendance_mark_batch", {
        p_tenant_id: c.tenantId, p_actor: c.userId, p_actor_role: c.role, p_data: m,
      });
    },
    lock: async (c: Ctx, sessionId: string) =>
      call<Row>(db, "attendance_lock_session", { p_tenant_id: c.tenantId, p_actor: c.userId, p_actor_role: c.role, p_session_id: sessionId }),
    async sectionDaily(c: Ctx, sectionId: string, query: unknown, academicSessionId?: string) {
      const { date } = dateQuery.parse(query);
      await assertSectionAccess(c, sectionId);
      const day = await call<Row>(db, "attendance_section_daily", { p_tenant_id: c.tenantId, p_section_id: sectionId, p_date: date ?? today(), p_academic_session_id: academicSessionId ?? null });
      return { ...day, items: await rowsInCampus(db, c, (day.items ?? []) as Row[], "student_id") };
    },
    /** Principal's morning view: unmarked sections and sections below the low-attendance line (default 85%). */
    async pulse(tenantId: string, query: unknown) {
      const q = pulseQuery.parse(query);
      return call<Row>(db, "attendance_pulse", { p_tenant_id: tenantId, p_date: q.date ?? today(), p_low_pct: q.low_pct });
    },
    /** Below the threshold (CBSE 75%) after `min_days` marked days, or a run of consecutive absent days. */
    async chronicAbsentees(c: Ctx, query: unknown) {
      const tenantId = c.tenantId;
      const q = chronicQuery.parse(query);
      const sessionId = q.academic_session_id ?? (await call<Paged<Row>>(db, "academics_list", { p_tenant_id: tenantId, p_kind: "session", p_filters: { status: "active" }, p_limit: 1, p_offset: 0 })).items[0]?.id;
      if (!sessionId) throw new ApiError(404, "not_found", "no active academic session");
      const items = await call<Row[]>(db, "attendance_chronic_absentees", {
        p_tenant_id: tenantId, p_session_id: sessionId, p_threshold: q.threshold_pct, p_as_of: q.as_of ?? today(), p_run: q.consecutive_days, p_min_days: q.min_days,
      });
      return { academic_session_id: sessionId, threshold_pct: q.threshold_pct, items: await rowsInCampus(db, c, items, "student_id") };
    },
    mySummary: async (c: Ctx, kind: "parent" | "student", query: unknown) => {
      const month = monthQuery.parse(query).month ?? today().slice(0, 7);
      return { month, items: await call<Row[]>(db, "attendance_my_summary", { p_tenant_id: c.tenantId, p_user_id: c.userId, p_kind: kind, p_month: month }) };
    },

    staffMark: async (c: Ctx, input: unknown) => {
      const m = staffMarkInput.parse(input);
      if (m.attendance_date > today()) throw new ApiError(422, "future_date", "attendance cannot be marked for a future date");
      return call<Row>(db, "staff_attendance_mark", { p_tenant_id: c.tenantId, p_actor: c.userId, p_data: m });
    },
    staffList: async (tenantId: string, query: unknown) => {
      const q = staffListQuery.parse(query ?? {});
      return call<Row>(db, "staff_attendance_list", { p_tenant_id: tenantId, p_date: q.month ? null : q.date ?? today(), p_month: q.month ?? null, p_staff_id: q.staff_id ?? null });
    },

    mapUpsert: async (c: Ctx, input: unknown) => call<Row>(db, "biometric_map_upsert", { p_tenant_id: c.tenantId, p_actor: c.userId, p_data: mappingInput.parse(input) }),
    mapDelete: async (c: Ctx, id: string) => call<boolean>(db, "biometric_map_delete", { p_tenant_id: c.tenantId, p_actor: c.userId, p_id: id }),
    mapList: async (tenantId: string, entityType: "student" | "staff" | undefined, page = { limit: 50, offset: 0 }) =>
      call<Paged<Row>>(db, "biometric_map_list", { p_tenant_id: tenantId, p_entity_type: entityType ?? null, p_limit: page.limit, p_offset: page.offset }),

    /** Raw ADMS punches for one IST day -> attendance (first punch = in, last = out, late after the cutoff). Manual marks always win. */
    reconcileBiometricPunches: async (c: Ctx, input: unknown = {}) => {
      const r = reconcileInput.parse(input);
      return call<Row>(db, "attendance_reconcile_biometric", { p_tenant_id: c.tenantId, p_actor: c.userId, p_date: r.date ?? today(), p_cutoff: r.cutoff });
    },
  };
}
export type AttendanceService = ReturnType<typeof createAttendanceService>;
