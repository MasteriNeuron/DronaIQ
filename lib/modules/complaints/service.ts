import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { can } from "@/lib/auth/rbac";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import {
  TICKET_CATEGORIES, TICKET_KINDS, TICKET_PRIORITIES, TICKET_STATUSES, canReadTicket, dueAt, effectivePriority, escalationLevel, formatTicketNo,
  isConfidential, transitionTicket, type TicketCategory, type TicketStatus,
} from "./engine";

export const createTicketSchema = z.object({
  kind: z.enum(TICKET_KINDS),
  category: z.enum(TICKET_CATEGORIES),
  priority: z.enum(TICKET_PRIORITIES).default("normal"),
  subject: z.string().trim().min(3).max(200),
  body: z.string().trim().min(5).max(4000),
  student_id: z.string().uuid().nullable().optional(),
  contact_phone: z.string().regex(/^\+91[6-9][0-9]{9}$/).nullable().optional(),
});
export const changeStatusSchema = z.object({ status: z.enum(TICKET_STATUSES), note: z.string().trim().max(2000).optional() });
export const commentSchema = z.object({ note: z.string().trim().min(1).max(2000), internal: z.boolean().default(false) });
export const assignSchema = z.object({ assigned_to: z.string().uuid().nullable() });

const COLS = "id, ticket_no, kind, category, priority, status, confidential, subject, body, student_id, submitted_by, contact_phone, assigned_to, due_at, resolved_at, resolution_note, created_at, updated_at";
type Ticket = { id: string; ticket_no: string; category: TicketCategory; status: TicketStatus; submitted_by: string | null; created_at: string; due_at: string; [k: string]: unknown };

export function createComplaintsService(db: SupabaseClient, opts: { now?: () => Date } = {}) {
  const now = () => (opts.now ?? (() => new Date()))();
  const isManager = (a: CampusOpsActor) => can(a.role, "desk:manage");

  async function guardianOwnsStudent(tenantId: string, userId: string, studentId: string): Promise<boolean> {
    const { data: g } = await db.from("guardians").select("id").eq("tenant_id", tenantId).eq("user_id", userId).maybeSingle();
    if (!g) return false;
    const { data } = await db.from("student_guardians").select("id").eq("tenant_id", tenantId).eq("guardian_id", g.id).eq("student_id", studentId).maybeSingle();
    return !!data;
  }

  async function load(a: CampusOpsActor, id: string): Promise<Ticket> {
    const { data, error } = await db.from("feedback_tickets").select(COLS).eq("tenant_id", a.tenantId).eq("id", id).maybeSingle();
    if (error) throw new ApiError(500, "server_error");
    // A ticket the caller may not read looks the same as one that does not exist.
    if (!data || !canReadTicket({ role: a.role, isAuthor: data.submitted_by === a.userId, category: data.category }) || (!isManager(a) && data.submitted_by !== a.userId))
      throw new ApiError(404, "not_found");
    return data as Ticket;
  }

  async function addEvent(a: CampusOpsActor, ticketId: string, e: { event: "created" | "status" | "comment" | "assigned"; from?: string | null; to?: string | null; note?: string | null; internal?: boolean }) {
    const { error } = await db.from("feedback_ticket_events").insert({
      tenant_id: a.tenantId, ticket_id: ticketId, actor_user_id: a.userId, event: e.event, from_status: e.from ?? null, to_status: e.to ?? null, note: e.note ?? null, internal: e.internal ?? false,
    });
    if (error) throw new ApiError(500, "server_error");
  }

  return {
    async create(a: CampusOpsActor, input: unknown, ipHash: string | null = null) {
      const v = createTicketSchema.parse(input);
      if (v.student_id && !isManager(a) && !(await guardianOwnsStudent(a.tenantId, a.userId, v.student_id))) throw new ApiError(403, "forbidden");
      const t = now();
      const priority = effectivePriority(v.kind, v.category, v.priority);
      const ymd = t.toISOString().slice(0, 10);
      for (let attempt = 0; attempt < 4; attempt++) {
        const { count } = await db.from("feedback_tickets").select("id", { count: "exact", head: true }).eq("tenant_id", a.tenantId).like("ticket_no", `FB/${ymd}/%`);
        const ticketNo = formatTicketNo(ymd, (count ?? 0) + 1 + attempt);
        const { data, error } = await db.from("feedback_tickets").insert({
          tenant_id: a.tenantId, ticket_no: ticketNo, kind: v.kind, category: v.category, priority, confidential: isConfidential(v.category),
          subject: v.subject, body: v.body, student_id: v.student_id ?? null, submitted_by: a.userId, contact_phone: v.contact_phone ?? null, created_at: t.toISOString(), due_at: dueAt(t, priority).toISOString(),
        }).select(COLS).single();
        if (!error) {
          await addEvent(a, data.id as string, { event: "created", to: "open" });
          await writeCampusAuditLog(db, { tenantId: a.tenantId, actorUserId: a.userId, actorRole: a.role, action: "desk.ticket_created", resourceType: "feedback_ticket", resourceId: data.id as string, ipHash, metadata: { category: v.category, kind: v.kind } });
          return data;
        }
        if (error.code !== "23505") throw new ApiError(500, "server_error");
      }
      throw new ApiError(409, "conflict");
    },

    /** Managers see all tickets they may read; everyone else sees only their own. Escalation level is computed per row. */
    async list(a: CampusOpsActor, f: { status?: string; category?: string; limit?: number; offset?: number } = {}) {
      let q = db.from("feedback_tickets").select(COLS).eq("tenant_id", a.tenantId).order("created_at", { ascending: false });
      if (!isManager(a)) q = q.eq("submitted_by", a.userId);
      else if (a.role === "admin_staff") q = q.eq("confidential", false);
      if (f.status) q = q.eq("status", f.status);
      if (f.category) q = q.eq("category", f.category);
      const limit = Math.min(Math.max(f.limit ?? 50, 1), 200), offset = Math.max(f.offset ?? 0, 0);
      const { data, error } = await q.range(offset, offset + limit - 1);
      if (error) throw new ApiError(500, "server_error");
      const n = now();
      return (data ?? []).map((t) => ({ ...t, escalation: escalationLevel(t as Ticket, n) }));
    },

    async get(a: CampusOpsActor, id: string) {
      const ticket = await load(a, id);
      let q = db.from("feedback_ticket_events").select("id, actor_user_id, event, from_status, to_status, note, internal, created_at").eq("tenant_id", a.tenantId).eq("ticket_id", id).order("created_at");
      if (!isManager(a)) q = q.eq("internal", false); // staff-only notes never reach the parent
      const { data, error } = await q;
      if (error) throw new ApiError(500, "server_error");
      return { ticket: { ...ticket, escalation: escalationLevel(ticket, now()) }, events: data ?? [] };
    },

    async changeStatus(a: CampusOpsActor, id: string, input: unknown, ipHash: string | null = null) {
      const v = changeStatusSchema.parse(input);
      const t = await load(a, id);
      // The parent may only reopen a resolved ticket ("not fixed") or close it as satisfied.
      if (!isManager(a) && !(t.status === "resolved" && (v.status === "in_progress" || v.status === "closed"))) throw new ApiError(403, "forbidden");
      const r = transitionTicket(t.status, v.status);
      if (!r.ok) throw new ApiError(409, "invalid_transition", r.reason);
      if (v.status === "resolved" && !v.note) throw new ApiError(422, "resolution_note_required");
      const stamp = now().toISOString();
      const patch: Record<string, unknown> = { status: v.status, updated_at: stamp };
      if (v.status === "resolved") { patch.resolved_at = stamp; patch.resolution_note = v.note; }
      if (v.status === "in_progress" && t.status === "resolved") patch.resolved_at = null;
      const { data, error } = await db.from("feedback_tickets").update(patch).eq("tenant_id", a.tenantId).eq("id", id).eq("status", t.status).select(COLS).maybeSingle();
      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(409, "conflict"); // someone else moved it first
      await addEvent(a, id, { event: "status", from: t.status, to: v.status, note: v.note ?? null });
      await writeCampusAuditLog(db, { tenantId: a.tenantId, actorUserId: a.userId, actorRole: a.role, action: "desk.ticket_status", resourceType: "feedback_ticket", resourceId: id, ipHash, metadata: { from: t.status, to: v.status } });
      return data;
    },

    async comment(a: CampusOpsActor, id: string, input: unknown) {
      const v = commentSchema.parse(input);
      const t = await load(a, id);
      if (t.status === "closed" || t.status === "rejected") throw new ApiError(409, "ticket_closed");
      const internal = isManager(a) ? v.internal : false;
      await addEvent(a, id, { event: "comment", note: v.note, internal });
      return { ok: true };
    },

    async assign(a: CampusOpsActor, id: string, input: unknown) {
      if (!isManager(a)) throw new ApiError(403, "forbidden");
      const v = assignSchema.parse(input);
      await load(a, id);
      if (v.assigned_to) {
        const { data } = await db.from("staff_profiles").select("id").eq("tenant_id", a.tenantId).eq("id", v.assigned_to).maybeSingle();
        if (!data) throw new ApiError(404, "not_found");
      }
      const { data, error } = await db.from("feedback_tickets").update({ assigned_to: v.assigned_to, updated_at: now().toISOString() }).eq("tenant_id", a.tenantId).eq("id", id).select(COLS).single();
      if (error) throw new ApiError(500, "server_error");
      await addEvent(a, id, { event: "assigned", note: v.assigned_to, internal: true });
      return data;
    },

    /** Open tickets past their SLA, worst first. Feeds the principal's dashboard and the escalation reminder. */
    async overdue(a: CampusOpsActor) {
      if (!isManager(a)) throw new ApiError(403, "forbidden");
      let q = db.from("feedback_tickets").select(COLS).eq("tenant_id", a.tenantId).in("status", ["open", "acknowledged", "in_progress"]).lt("due_at", now().toISOString()).order("due_at");
      if (a.role === "admin_staff") q = q.eq("confidential", false);
      const { data, error } = await q.limit(200);
      if (error) throw new ApiError(500, "server_error");
      const n = now();
      return (data ?? []).map((t) => ({ ...t, escalation: escalationLevel(t as Ticket, n) }));
    },
  };
}
export type ComplaintsService = ReturnType<typeof createComplaintsService>;
