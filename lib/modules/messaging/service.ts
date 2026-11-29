import { z } from "zod";
import { call, type Rpc } from "@/lib/db/rpc";
import { isValidStorageKey } from "../homework/engine";
import type { Paged } from "../common";
import { uuid } from "../common";
import type { TenantContext } from "@/lib/auth/rbac";

type Row = Record<string, unknown>;
type Ctx = Pick<TenantContext, "tenantId" | "userId" | "role">;

/** Teacher quiet hours (IST). A parent message sent inside them is stored but raises no notification until the morning. */
export const QUIET_START_HOUR = 20;
export const QUIET_END_HOUR = 7;
export function isQuietHours(at: Date, start = QUIET_START_HOUR, end = QUIET_END_HOUR): boolean {
  const h = new Date(at.getTime() + 330 * 60_000).getUTCHours();
  return start < end ? h >= start && h < end : h >= start || h < end;
}

const attachment = z.object({
  name: z.string().trim().min(1).max(200),
  storage_key: z.string().trim().min(3).max(500).refine(isValidStorageKey, "storage_key must be an internal object key (no URL, no path traversal)"),
  mime_type: z.string().trim().min(3).max(120),
  size_bytes: z.number().int().positive().max(10 * 1024 * 1024),
}).strict();
const body = z.string().trim().min(1).max(2000);

export const conversationInput = z.object({
  student_id: uuid, staff_id: uuid.optional(), guardian_id: uuid.optional(),
  subject: z.string().trim().min(1).max(200), body, attachments: z.array(attachment).max(5).default([]),
}).strict();
export const messageInput = z.object({ body, attachments: z.array(attachment).max(5).default([]) }).strict();

export function createMessagingService(db: Rpc, opts: { now?: () => Date; quietStart?: number; quietEnd?: number } = {}) {
  const now = () => (opts.now ?? (() => new Date()))().toISOString();
  const qs = opts.quietStart ?? QUIET_START_HOUR, qe = opts.quietEnd ?? QUIET_END_HOUR;
  return {
    async startConversation(c: Ctx, input: unknown) {
      const i = conversationInput.parse(input);
      return call<{ conversation: Row; message: Row; queued_for_morning: boolean }>(db, "messaging_create_conversation", {
        p_tenant_id: c.tenantId, p_actor: c.userId, p_role: c.role, p_now: now(), p_quiet_start: qs, p_quiet_end: qe,
        p_data: { student_id: i.student_id, staff_id: i.staff_id, guardian_id: i.guardian_id, subject: i.subject, body: i.body, attachments_json: i.attachments },
      });
    },
    async post(c: Ctx, conversationId: string, input: unknown) {
      const i = messageInput.parse(input);
      return call<{ message: Row; queued_for_morning: boolean }>(db, "messaging_post_message", {
        p_tenant_id: c.tenantId, p_actor: c.userId, p_role: c.role, p_conversation_id: conversationId, p_body: i.body, p_attachments: i.attachments, p_now: now(), p_quiet_start: qs, p_quiet_end: qe,
      });
    },
    close: async (c: Ctx, id: string) => call<Row>(db, "messaging_close_conversation", { p_tenant_id: c.tenantId, p_actor: c.userId, p_role: c.role, p_conversation_id: id }),
    list: async (c: Ctx, page = { limit: 30, offset: 0 }) =>
      call<{ items: Row[] }>(db, "messaging_list_conversations", { p_tenant_id: c.tenantId, p_actor: c.userId, p_role: c.role, p_limit: page.limit, p_offset: page.offset }),
    get: async (c: Ctx, id: string, limit = 100) =>
      call<{ conversation: Row; messages: Row[] }>(db, "messaging_get_conversation", { p_tenant_id: c.tenantId, p_actor: c.userId, p_role: c.role, p_conversation_id: id, p_limit: limit }),
    /** Morning job: notifies teachers about parent messages that arrived during quiet hours. */
    releaseQueued: async (tenantId: string) =>
      call<number>(db, "messaging_release_queued", { p_tenant_id: tenantId, p_now: now(), p_quiet_start: qs, p_quiet_end: qe }),

    notifications: {
      list: async (c: Ctx, query: { unread_only?: boolean; limit?: number; offset?: number } = {}) =>
        call<{ unread_count: number; total: number; items: Row[] }>(db, "notifications_list", { p_tenant_id: c.tenantId, p_user_id: c.userId, p_unread_only: Boolean(query.unread_only), p_limit: query.limit ?? 20, p_offset: query.offset ?? 0 }),
      markRead: async (c: Ctx, id: string) => call<boolean>(db, "notifications_mark_read", { p_tenant_id: c.tenantId, p_user_id: c.userId, p_id: id }),
      markAllRead: async (c: Ctx) => call<number>(db, "notifications_mark_all_read", { p_tenant_id: c.tenantId, p_user_id: c.userId }),
    },
  };
}
export type MessagingService = ReturnType<typeof createMessagingService>;
export type { Paged };
