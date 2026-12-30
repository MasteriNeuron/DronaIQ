import type { SupabaseClient } from "@supabase/supabase-js";
import { isPermission, type Permission } from "@/lib/auth/rbac";
import { ApiError } from "@/lib/api/errors";
import { allows, decideApproval, isDelegable, mayGrant, type Principal } from "@/lib/authz/engine";
import { KIND, RAISE_SCHEMA, decisionError, isRequestKind, type RequestKind } from "./kinds";

/**
 * Raising, listing and deciding approval requests. Every call takes the caller's Principal (lib/authz), never a role
 * from the request; the school is always the principal's. The database refuses self-decisions on its own as well.
 */
export interface RequestRow {
  id: string; kind: RequestKind; title: string; status: string; requestedBy: string; subjectUserId: string | null;
  campusId: string | null; departmentKind: string | null; createdAt: string; expiresAt: string; decidedBy: string | null; decisionNote: string | null;
}

const toRow = (r: Record<string, unknown>): RequestRow => ({
  id: String(r.id), kind: r.kind as RequestKind, title: String(r.title), status: String(r.status), requestedBy: String(r.requested_by), subjectUserId: (r.subject_user_id as string | null) ?? null,
  campusId: (r.campus_id as string | null) ?? null, departmentKind: (r.department_kind as string | null) ?? null, createdAt: String(r.created_at), expiresAt: String(r.expires_at),
  decidedBy: (r.decided_by as string | null) ?? null, decisionNote: (r.decision_note as string | null) ?? null,
});

const COLS = "id, kind, title, status, requested_by, subject_user_id, campus_id, department_kind, created_at, expires_at, decided_by, decision_note";

async function one<T>(q: PromiseLike<{ data: T | null; error: unknown }>, notFound = "Not found in your school."): Promise<T> {
  const { data, error } = await q;
  if (error) throw new ApiError(500, "server_error");
  if (!data) throw new ApiError(404, "not_found", notFound);
  return data;
}

export function createWorkflowService(db: SupabaseClient) {
  async function insertRequest(p: Principal, kind: RequestKind, fields: { title: string; subjectType: string; subjectUserId?: string | null; campusId?: string | null; payload?: Record<string, unknown> }) {
    const { data, error } = await db.from("approval_requests").insert({
      tenant_id: p.tenantId, kind, subject_type: fields.subjectType, subject_user_id: fields.subjectUserId ?? null, campus_id: fields.campusId ?? null,
      department_kind: KIND[kind].departments[0] ?? null, title: fields.title, payload: fields.payload ?? {}, requested_by: p.userId,
    }).select(COLS).single();
    if (error) throw new ApiError(error.code === "23505" ? 409 : 500, error.code === "23505" ? "conflict" : "server_error", error.code === "23505" ? "There is already an open request for this." : undefined);
    return toRow(data as Record<string, unknown>);
  }
  /** A domain row failed after its request was created: close the request so nothing is left half-raised. */
  const cancel = (p: Principal, id: string) => db.from("approval_requests").update({ status: "cancelled" }).eq("tenant_id", p.tenantId).eq("id", id);

  return {
    async raise(p: Principal, kind: unknown, input: unknown): Promise<RequestRow> {
      if (!isRequestKind(kind)) throw new ApiError(400, "invalid_request", "Unknown request type.");
      if (!allows(p, KIND[kind].raise)) throw new ApiError(403, "forbidden");
      const t = p.tenantId;

      if (kind === "guardian_verification") {
        const v = RAISE_SCHEMA.guardian_verification.parse(input);
        const link = await one(db.from("student_guardians").select("id, guardian_id, guardians(user_id, full_name), students(full_name)").eq("tenant_id", t).eq("id", v.studentGuardianId).maybeSingle());
        const g = (link as unknown as { guardians?: { user_id: string | null; full_name: string } | null; students?: { full_name: string } | null });
        const req = await insertRequest(p, kind, { title: `Verify ${g.guardians?.full_name ?? "guardian"} for ${g.students?.full_name ?? "student"}`, subjectType: "guardian_verification", subjectUserId: g.guardians?.user_id ?? null, payload: { method: v.method } });
        const { error } = await db.from("guardian_verifications").insert({ tenant_id: t, student_guardian_id: v.studentGuardianId, method: v.method, evidence_note: v.evidenceNote, requested_by: p.userId, approval_request_id: req.id });
        if (error) { await cancel(p, req.id); throw new ApiError(error.code === "23505" ? 409 : 500, error.code === "23505" ? "conflict" : "server_error", error.code === "23505" ? "This guardian already has a verification open." : undefined); }
        return req;
      }

      if (kind === "student_transfer") {
        const v = RAISE_SCHEMA.student_transfer.parse(input);
        const s = await one(db.from("students").select("id, full_name").eq("tenant_id", t).eq("id", v.studentId).maybeSingle(), "That student is not in your school.") as { full_name: string };
        if (v.transferKind === "section_change") await one(db.from("sections").select("id").eq("tenant_id", t).eq("id", v.toSectionId).maybeSingle(), "That section is not in your school.");
        if (v.transferKind === "campus_change") await one(db.from("campuses").select("id").eq("tenant_id", t).eq("id", v.toCampusId).maybeSingle(), "That campus is not in your school.");
        const req = await insertRequest(p, kind, { title: `Transfer: ${s.full_name}`, subjectType: "student_transfer", campusId: v.transferKind === "campus_change" ? v.toCampusId : null, payload: { transfer_kind: v.transferKind } });
        const { error } = await db.from("student_transfers").insert({
          tenant_id: t, student_id: v.studentId, kind: v.transferKind, to_section_id: v.transferKind === "section_change" ? v.toSectionId : null, to_campus_id: v.transferKind === "campus_change" ? v.toCampusId : null,
          destination_school: v.transferKind === "outgoing" ? v.destinationSchool : null, reason: v.reason, effective_on: v.effectiveOn, requested_by: p.userId, approval_request_id: req.id,
        });
        if (error) { await cancel(p, req.id); throw new ApiError(error.code === "23505" ? 409 : 500, error.code === "23505" ? "conflict" : "server_error", error.code === "23505" ? "This student already has a transfer open." : undefined); }
        return req;
      }

      if (kind === "promotion") {
        const v = RAISE_SCHEMA.promotion.parse(input);
        await one(db.from("sections").select("id").eq("tenant_id", t).eq("id", v.fromSectionId).maybeSingle(), "That section is not in your school.");
        await one(db.from("academic_sessions").select("id").eq("tenant_id", t).eq("id", v.toSessionId).maybeSingle(), "That session is not in your school.");
        return insertRequest(p, kind, { title: "Promote a section", subjectType: "section", payload: { from_section_id: v.fromSectionId, to_session_id: v.toSessionId, reason: v.reason } });
      }

      if (kind === "substitution") {
        const v = RAISE_SCHEMA.substitution.parse(input);
        if (v.absentStaffId === v.substituteStaffId) throw new ApiError(400, "invalid_request", "The substitute must be a different teacher.");
        await one(db.from("timetable_slots").select("id").eq("tenant_id", t).eq("id", v.timetableSlotId).maybeSingle(), "That period is not in your school.");
        const sub = await one(db.from("staff_profiles").select("user_id, full_name").eq("tenant_id", t).eq("id", v.substituteStaffId).maybeSingle(), "That teacher is not in your school.") as { user_id: string | null; full_name: string };
        await one(db.from("staff_profiles").select("id").eq("tenant_id", t).eq("id", v.absentStaffId).maybeSingle(), "That teacher is not in your school.");
        return insertRequest(p, kind, { title: `Substitute: ${sub.full_name} on ${v.substitutionDate}`, subjectType: "timetable_slot", subjectUserId: sub.user_id, payload: {
          timetable_slot_id: v.timetableSlotId, substitution_date: v.substitutionDate, absent_staff_id: v.absentStaffId, substitute_staff_id: v.substituteStaffId, reason: v.reason } });
      }

      // access_grant
      const raw = (input ?? {}) as { scopeKind?: unknown; scopeRef?: unknown };
      if ((raw.scopeKind !== undefined && raw.scopeKind !== "school") || (raw.scopeRef !== undefined && raw.scopeRef !== null)) {
        // Resource-level checks are not applied by the school's pages yet, so a grant limited to one class, section or student
        // would act on the whole school. Until they are, temporary access is school-wide only (audit finding H2).
        throw new ApiError(400, "invalid_request", "Temporary access can only be given for the whole school for now. Limiting it to one campus, class or student is not enforced yet.");
      }
      const v = RAISE_SCHEMA.access_grant.parse(input);
      if (!isPermission(v.permission)) throw new ApiError(400, "invalid_request", "Unknown permission.");
      if (!isDelegable(v.permission)) throw new ApiError(400, "invalid_request", "That permission cannot be given as temporary access.");
      const m = await one(db.from("tenant_memberships").select("id, user_id, status").eq("tenant_id", t).eq("id", v.membershipId).maybeSingle(), "That person is not in your school.") as { user_id: string; status: string };
      if (m.status !== "active") throw new ApiError(400, "invalid_request", "That account is not active.");
      return insertRequest(p, kind, { title: `Temporary access: ${v.permission} for ${v.days} days`, subjectType: "tenant_membership", subjectUserId: m.user_id, payload: {
        membership_id: v.membershipId, user_id: m.user_id, permission: v.permission, scope_kind: v.scopeKind, scope_ref: v.scopeRef ?? "", days: v.days, reason: v.reason } });
    },

    /** Open requests this person may decide: everyone else's, of kinds they decide, within their scope. */
    /** Pending requests this person may decide. The permission filter runs BEFORE any cap: it pages through the school's
     *  pending requests (newest first) until it has enough that the person may decide, so a busy school's old-but-theirs
     *  requests are not hidden behind 200 newer ones they cannot decide (audit finding L2). */
    async inbox(p: Principal): Promise<RequestRow[]> {
      const PAGE = 200, WANT = 200, MAX_PAGES = 10;
      const out: RequestRow[] = [];
      for (let page = 0; page < MAX_PAGES && out.length < WANT; page++) {
        const { data, error } = await db.from("approval_requests").select(COLS).eq("tenant_id", p.tenantId).eq("status", "pending").gt("expires_at", new Date().toISOString())
          .order("created_at", { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
        if (error) return [];
        const rows = (data ?? []).map((r) => toRow(r as Record<string, unknown>));
        for (const r of rows) {
          if (out.length >= WANT) break;
          if (isRequestKind(r.kind) && decideApproval(p, KIND[r.kind].decide, { tenantId: p.tenantId, requestedBy: r.requestedBy, subjectUserId: r.subjectUserId, campusId: r.campusId }).allow) out.push(r);
        }
        if (rows.length < PAGE) break;
      }
      return out;
    },

    async mine(p: Principal): Promise<RequestRow[]> {
      const { data, error } = await db.from("approval_requests").select(COLS).eq("tenant_id", p.tenantId).eq("requested_by", p.userId).order("created_at", { ascending: false }).limit(100);
      return error ? [] : (data ?? []).map((r) => toRow(r as Record<string, unknown>));
    },

    async decide(p: Principal, requestId: string, decision: "approved" | "rejected", note: string): Promise<{ id: string; status: string }> {
      const raw = await one(db.from("approval_requests").select(`${COLS}, payload`).eq("tenant_id", p.tenantId).eq("id", requestId).maybeSingle(), "That request was not found in your school.") as Record<string, unknown>;
      const r = toRow(raw);
      if (!isRequestKind(r.kind)) throw new ApiError(400, "invalid_request");
      const d = decideApproval(p, KIND[r.kind].decide, { tenantId: p.tenantId, requestedBy: r.requestedBy, subjectUserId: r.subjectUserId, campusId: r.campusId });
      if (!d.allow) throw new ApiError(403, "forbidden", decisionError("42501").message);
      // a grant can only hand out what the decider holds school-wide
      if (r.kind === "access_grant" && decision === "approved" && !mayGrant(p, String((raw.payload as Record<string, unknown>)?.permission ?? ""))) {
        throw new ApiError(403, "forbidden", "You can only give access you have yourself, across the whole school.");
      }
      const { error } = await db.rpc("approval_decide", { p_tenant_id: p.tenantId, p_request_id: requestId, p_actor: p.userId, p_decision: decision, p_note: note.slice(0, 1000) });
      if (error) { const e = decisionError(error.code); throw new ApiError(e.status, e.status === 500 ? "server_error" : e.status === 409 ? "conflict" : e.status === 404 ? "not_found" : "forbidden", e.message); }
      return { id: requestId, status: decision };
    },

    /** Revoke a temporary grant early (the grantee may also give theirs up). */
    async revokeGrant(p: Principal, grantId: string, reason: string) {
      const g = await one(db.from("access_grants").select("id, user_id, revoked_at").eq("tenant_id", p.tenantId).eq("id", grantId).maybeSingle(), "That access was not found in your school.") as { user_id: string; revoked_at: string | null };
      if (g.revoked_at) throw new ApiError(409, "conflict", "Already revoked.");
      if (g.user_id !== p.userId && !allows(p, "access:grant")) throw new ApiError(403, "forbidden");
      const { error } = await db.from("access_grants").update({ revoked_at: new Date().toISOString(), revoked_by: p.userId, revoke_reason: reason.slice(0, 500) || null }).eq("tenant_id", p.tenantId).eq("id", grantId).is("revoked_at", null);
      if (error) throw new ApiError(500, "server_error");
      return { id: grantId, revoked: true };
    },
  };
}

export type WorkflowService = ReturnType<typeof createWorkflowService>;
export const decidePermissionOf = (kind: RequestKind): Permission => KIND[kind].decide;
