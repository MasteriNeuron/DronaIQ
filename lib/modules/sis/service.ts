import { call, type Rpc } from "@/lib/db/rpc";
import type { Paged } from "../common";
import type { Actor } from "../academics/service";
import { enrollmentInput, linkGuardianInput, studentCreate, studentFilters, studentPatch } from "./schemas";

export type Row = Record<string, unknown>;
const compact = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

export function createSisService(db: Rpc) {
  return {
    /** One transaction: student + primary guardian (new, or an existing sibling guardian matched by id/phone) + first enrollment. */
    createStudent: async (a: Actor, input: unknown) =>
      call<{ student: Row; guardian_id: string; guardian_reused: boolean }>(db, "sis_create_student", { p_tenant_id: a.tenantId, p_actor: a.userId, p_data: studentCreate.parse(input) }),
    /** Link an existing guardian (siblings) or add another one to a student without duplicating the guardian row. */
    linkGuardian: async (a: Actor, studentId: string, input: unknown) =>
      call<Row>(db, "sis_link_guardian", { p_tenant_id: a.tenantId, p_actor: a.userId, p_student_id: studentId, p_data: compact(linkGuardianInput.parse(input)) }),
    updateStudent: async (a: Actor, studentId: string, input: unknown) =>
      call<Row>(db, "sis_update_student", { p_tenant_id: a.tenantId, p_actor: a.userId, p_student_id: studentId, p_patch: studentPatch.parse(input) }),
    enroll: async (a: Actor, studentId: string, input: unknown) =>
      call<Row>(db, "sis_enroll_student", { p_tenant_id: a.tenantId, p_actor: a.userId, p_student_id: studentId, p_data: enrollmentInput.parse(input) }),
    /** `assignedToUser` limits a teacher to students in the sections they teach (the service role bypasses RLS, so the scope is applied here). */
    listStudents: async (tenantId: string, filters: unknown, page = { limit: 50, offset: 0 }, scope: { assignedToUser?: string } = {}) => {
      const f = compact(studentFilters.parse(filters ?? {}));
      if (scope.assignedToUser) f.assigned_to_user = scope.assignedToUser;
      return call<Paged<Row>>(db, "sis_list_students", { p_tenant_id: tenantId, p_filters: f, p_limit: page.limit, p_offset: page.offset });
    },
    /** Campus-aware list for a named person: the database resolves their campus scope (M27 and M28) and returns only the students they may see. Use this for every person-facing list and export. */
    listStudentsFor: async (tenantId: string, actorUserId: string, filters: unknown, page = { limit: 50, offset: 0 }, scope: { assignedToUser?: string } = {}) => {
      const f = compact(studentFilters.parse(filters ?? {}));
      if (scope.assignedToUser) f.assigned_to_user = scope.assignedToUser;
      return call<Paged<Row>>(db, "sis_list_students_scoped_v1", { p_tenant_id: tenantId, p_actor_id: actorUserId, p_filters: f, p_limit: page.limit, p_offset: page.offset });
    },
    /** Unscoped detail: for system use only (no person-facing route calls it). Use getStudentFor. */
    async getStudent(tenantId: string, studentId: string, scope: { assignedToUser?: string } = {}) {
      if (scope.assignedToUser) {
        const visible = await call<Paged<Row>>(db, "sis_list_students", { p_tenant_id: tenantId, p_filters: { student_id: studentId, assigned_to_user: scope.assignedToUser }, p_limit: 1, p_offset: 0 });
        if (visible.total === 0) return null;
      }
      return call<Row | null>(db, "sis_get_student", { p_tenant_id: tenantId, p_student_id: studentId, p_include_medical: true });
    },
    /** Student detail for a named person (campus-scoped in SQL). Returns null for a student outside their scope, exactly as for one that does not exist. */
    async getStudentFor(tenantId: string, actorUserId: string, studentId: string, scope: { assignedToUser?: string } = {}) {
      if (scope.assignedToUser) {
        const visible = await call<Paged<Row>>(db, "sis_list_students_scoped_v1", { p_tenant_id: tenantId, p_actor_id: actorUserId, p_filters: { student_id: studentId, assigned_to_user: scope.assignedToUser }, p_limit: 1, p_offset: 0 });
        if (visible.total === 0) return null;
      }
      return call<Row | null>(db, "sis_get_student_scoped_v1", { p_tenant_id: tenantId, p_actor_id: actorUserId, p_student_id: studentId, p_include_medical: true });
    },
    /** True when this person may see this student (school-wide, or the student's current campus is one of theirs). Guards the writes and nested reads that take a student id. */
    studentInScope: async (tenantId: string, actorUserId: string, studentId: string) =>
      (await call<boolean>(db, "sis_student_in_scope_v1", { p_tenant_id: tenantId, p_actor_id: actorUserId, p_student_id: studentId })) === true,
    guardianInScope: async (tenantId: string, actorUserId: string, guardianId: string) =>
      (await call<boolean>(db, "sis_guardian_in_scope_v1", { p_tenant_id: tenantId, p_actor_id: actorUserId, p_guardian_id: guardianId })) === true,
    myStudentRecord: async (tenantId: string, userId: string) => call<Row | null>(db, "sis_student_for_user", { p_tenant_id: tenantId, p_user_id: userId }),
    myChildren: async (tenantId: string, userId: string) => call<Row[]>(db, "sis_children_for_user", { p_tenant_id: tenantId, p_user_id: userId }),
    /** Unscoped directory: system use only. Use listGuardiansFor. */
    listGuardians: async (tenantId: string, q: string | undefined, page = { limit: 50, offset: 0 }) =>
      call<Paged<Row>>(db, "sis_list_guardians", { p_tenant_id: tenantId, p_q: q ?? null, p_limit: page.limit, p_offset: page.offset }),
    listGuardiansFor: async (tenantId: string, actorUserId: string, q: string | undefined, page = { limit: 50, offset: 0 }) =>
      call<Paged<Row>>(db, "sis_list_guardians_scoped_v1", { p_tenant_id: tenantId, p_actor_id: actorUserId, p_q: q ?? null, p_limit: page.limit, p_offset: page.offset }),
  };
}
export type SisService = ReturnType<typeof createSisService>;
