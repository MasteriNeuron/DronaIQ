import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { sendTelegram } from "@/lib/eklavya/telegram";
import { writeAuditLog } from "@/lib/modules/audit";

/**
 * A school's helpdesk with the DronaIQ team (migration 059). The school side always passes the school from the signed-in
 * session; the DronaIQ side (Founder HQ) is for platform admins only, checked by the caller. New tickets and school
 * replies alert the team on Telegram when it is configured.
 */

export const CATEGORIES = ["technical", "login", "billing", "setup", "data", "website", "feature", "other"] as const;
export const CATEGORY_LABEL: Record<(typeof CATEGORIES)[number], string> = {
  technical: "Something is not working", login: "Signing in or accounts", billing: "Plan, payment or invoice", setup: "Setting up the school",
  data: "Wrong or missing data", website: "School website", feature: "A feature request", other: "Something else",
};
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const STATUSES = ["open", "in_progress", "waiting_on_school", "resolved", "closed"] as const;
export type Status = (typeof STATUSES)[number];
export const statusTone = (s: Status) => (s === "waiting_on_school" ? "warn" : s === "resolved" || s === "closed" ? "ok" : "neutral") as "warn" | "ok" | "neutral";
export const STATUS_LABEL: Record<Status, string> = { open: "Open", in_progress: "Being worked on", waiting_on_school: "Waiting for your reply", resolved: "Resolved", closed: "Closed" };

export const NewTicket = z.object({
  subject: z.string().trim().min(3, "write a short subject").max(160),
  category: z.enum(CATEGORIES),
  priority: z.enum(PRIORITIES).default("normal"),
  body: z.string().trim().min(10, "describe the problem in a sentence or two").max(5000),
});
export const Reply = z.object({ body: z.string().trim().min(1, "write a reply").max(5000) });

export interface TicketRow {
  id: string; tenant_id: string; number: string; raised_by: string; category: string; priority: string; subject: string;
  status: Status; last_side: "school" | "dronaiq"; last_activity_at: string; created_at: string;
}
export interface MessageRow { id: string; author_id: string; side: "school" | "dronaiq"; body: string; created_at: string }

const now = () => new Date().toISOString();
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function createSchoolSupport(db: SupabaseClient, alert: (text: string) => Promise<unknown> = (t) => sendTelegram(t).catch(() => null)) {
  async function ticketFor(tenantId: string | null, id: string): Promise<TicketRow | null> {
    let q = db.from("school_support_tickets").select("*").eq("id", id);
    if (tenantId) q = q.eq("tenant_id", tenantId);
    const { data } = await q.maybeSingle();
    return (data as TicketRow | null) ?? null;
  }
  async function messages(t: TicketRow): Promise<MessageRow[]> {
    const { data } = await db.from("school_support_messages").select("id, author_id, side, body, created_at").eq("tenant_id", t.tenant_id).eq("ticket_id", t.id).order("created_at").limit(500);
    return (data ?? []) as MessageRow[];
  }

  return {
    // ---- the school's side -------------------------------------------------------------------------------------
    async listForSchool(tenantId: string): Promise<TicketRow[]> {
      const { data } = await db.from("school_support_tickets").select("*").eq("tenant_id", tenantId).order("last_activity_at", { ascending: false }).limit(200);
      return (data ?? []) as TicketRow[];
    },
    async threadForSchool(tenantId: string, id: string) {
      const t = await ticketFor(tenantId, id);
      return t ? { ticket: t, messages: await messages(t) } : null;
    },
    async create(a: { tenantId: string; userId: string; role: string; schoolName: string }, input: z.infer<typeof NewTicket>): Promise<TicketRow> {
      const { data, error } = await db.from("school_support_tickets").insert({ tenant_id: a.tenantId, raised_by: a.userId, category: input.category, priority: input.priority, subject: input.subject }).select("*").single();
      if (error || !data) throw new Error("could not create the ticket");
      const t = data as TicketRow;
      await db.from("school_support_messages").insert({ tenant_id: a.tenantId, ticket_id: t.id, author_id: a.userId, side: "school", body: input.body });
      await writeAuditLog(db, { tenantId: a.tenantId, actorUserId: a.userId, actorRole: a.role, action: "support.ticket_created", resourceType: "school_support_ticket", resourceId: t.id });
      await alert(`🎫 ${t.number} · ${a.schoolName}\n${CATEGORY_LABEL[input.category]} · ${input.priority}\n${input.subject}\n\n${clip(input.body, 600)}`);
      return t;
    },
    /** The school writes back; a resolved or waiting ticket opens again. A closed ticket stays closed (raise a new one). */
    async replyAsSchool(a: { tenantId: string; userId: string; schoolName: string }, id: string, body: string): Promise<boolean> {
      const t = await ticketFor(a.tenantId, id);
      if (!t || t.status === "closed") return false;
      await db.from("school_support_messages").insert({ tenant_id: a.tenantId, ticket_id: t.id, author_id: a.userId, side: "school", body });
      await db.from("school_support_tickets").update({ status: t.status === "in_progress" ? "in_progress" : "open", last_side: "school", last_activity_at: now(), updated_at: now() }).eq("tenant_id", a.tenantId).eq("id", t.id);
      await alert(`💬 ${t.number} · ${a.schoolName} replied\n${t.subject}\n\n${clip(body, 600)}`);
      return true;
    },
    async closeBySchool(a: { tenantId: string; userId: string; role: string }, id: string): Promise<boolean> {
      const t = await ticketFor(a.tenantId, id);
      if (!t || t.status === "closed") return false;
      await db.from("school_support_tickets").update({ status: "closed", last_activity_at: now(), updated_at: now() }).eq("tenant_id", a.tenantId).eq("id", t.id);
      await writeAuditLog(db, { tenantId: a.tenantId, actorUserId: a.userId, actorRole: a.role, action: "support.ticket_closed", resourceType: "school_support_ticket", resourceId: t.id });
      return true;
    },

    // ---- DronaIQ's side (Founder HQ; the caller checks platform admin) ------------------------------------------
    async listAll(status?: Status): Promise<(TicketRow & { school: string })[]> {
      let q = db.from("school_support_tickets").select("*").order("last_activity_at", { ascending: false }).limit(300);
      if (status) q = q.eq("status", status);
      const { data } = await q;
      const rows = (data ?? []) as TicketRow[];
      const ids = [...new Set(rows.map((r) => r.tenant_id))];
      const { data: ts } = ids.length ? await db.from("tenants").select("id, name").in("id", ids) : { data: [] };
      const name = new Map((ts ?? []).map((t) => [t.id as string, t.name as string]));
      return rows.map((r) => ({ ...r, school: name.get(r.tenant_id) ?? "School" }));
    },
    async threadForHq(id: string) {
      const t = await ticketFor(null, id);
      return t ? { ticket: t, messages: await messages(t) } : null;
    },
    async replyAsDronaiq(adminId: string, id: string, body: string, status: Status): Promise<boolean> {
      const t = await ticketFor(null, id);
      if (!t) return false;
      await db.from("school_support_messages").insert({ tenant_id: t.tenant_id, ticket_id: t.id, author_id: adminId, side: "dronaiq", body });
      await db.from("school_support_tickets").update({ status, last_side: "dronaiq", last_activity_at: now(), updated_at: now() }).eq("tenant_id", t.tenant_id).eq("id", t.id);
      await writeAuditLog(db, { tenantId: t.tenant_id, actorUserId: adminId, actorRole: "platform_admin", action: "support.ticket_answered", resourceType: "school_support_ticket", resourceId: t.id, metadata: { status } });
      return true;
    },
    async setStatus(adminId: string, id: string, status: Status): Promise<boolean> {
      const t = await ticketFor(null, id);
      if (!t) return false;
      await db.from("school_support_tickets").update({ status, updated_at: now() }).eq("tenant_id", t.tenant_id).eq("id", t.id);
      await writeAuditLog(db, { tenantId: t.tenant_id, actorUserId: adminId, actorRole: "platform_admin", action: "support.ticket_status", resourceType: "school_support_ticket", resourceId: t.id, metadata: { status } });
      return true;
    },
  };
}
