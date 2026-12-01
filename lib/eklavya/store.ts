import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import type { EklavyaCategory, EklavyaPriority, TicketStatus, VisitorRole } from "./config";

/**
 * Eklavya's storage: DronaIQ's own Supabase, platform-level tables that only the service role can reach (see migration
 * 044). Every conversation read and write goes through the httpOnly cookie's secret (see session.ts), and a ticket is
 * only ever created for the conversation that the cookie opens, so a visitor can never touch another visitor's chat.
 */
export interface StoredMessage { role: "user" | "assistant"; text: string; at: number }

export interface Conversation {
  id: string;
  secretHash: string;
  name: string;
  email: string;
  phone: string;
  school: string | null;
  role: VisitorRole;
  topic: EklavyaCategory | null;
  messages: StoredMessage[];
  dayKey: string;
  dayCount: number;
  strikes: number;
  lockedAt: string | null;
  liveCode: string | null;
  liveAt: string | null;
}

export interface Ticket {
  id: string;
  number: string;
  conversationId: string;
  name: string;
  email: string;
  phone: string;
  school: string | null;
  category: EklavyaCategory;
  priority: EklavyaPriority;
  subject: string;
  description: string;
  status: TicketStatus;
  createdAt: string;
  transcript: StoredMessage[];
}

export interface NewTicket {
  conversationId: string;
  idemKey: string;
  fingerprint: string;
  name: string;
  email: string;
  phone: string;
  school: string | null;
  category: EklavyaCategory;
  priority: EklavyaPriority;
  subject: string;
  description: string;
  transcript: StoredMessage[];
}

export interface EklavyaStore {
  createConversation(c: Omit<Conversation, "dayKey" | "dayCount" | "strikes" | "lockedAt" | "liveCode" | "liveAt">): Promise<boolean>;
  getConversation(id: string): Promise<Conversation | null>;
  appendTurn(id: string, messages: StoredMessage[], dayKey: string, counts: boolean): Promise<boolean>;
  addStrike(id: string, lockNow: boolean): Promise<number | null>;
  setLive(id: string, code: string): Promise<boolean>;
  isBlocked(hashes: string[]): Promise<boolean>;
  block(hashes: string[], reason: string): Promise<void>;
  createTicket(t: NewTicket, windowSeconds: number): Promise<{ ticket: Ticket; duplicate: boolean }>;
  setNotify(ticketId: string, notify: Record<string, unknown>): Promise<void>;
  listTickets(limit: number, status?: TicketStatus): Promise<Ticket[]>;
  setTicketStatus(id: string, status: TicketStatus): Promise<boolean>;
}

type Row = Record<string, unknown>;
const conv = (r: Row): Conversation => ({
  id: String(r.id), secretHash: String(r.secret_hash), name: String(r.name), email: String(r.email), phone: String(r.phone),
  school: (r.school as string | null) ?? null, role: r.role as VisitorRole, topic: (r.topic as EklavyaCategory | null) ?? null,
  messages: Array.isArray(r.messages) ? (r.messages as StoredMessage[]) : [], dayKey: String(r.day_key), dayCount: Number(r.day_count ?? 0),
  strikes: Number(r.strikes ?? 0), lockedAt: (r.locked_at as string | null) ?? null, liveCode: (r.live_code as string | null) ?? null, liveAt: (r.live_at as string | null) ?? null,
});
const ticket = (r: Row): Ticket => ({
  id: String(r.id), number: String(r.number), conversationId: String(r.conversation_id), name: String(r.name), email: String(r.email), phone: String(r.phone),
  school: (r.school as string | null) ?? null, category: r.category as EklavyaCategory, priority: r.priority as EklavyaPriority, subject: String(r.subject),
  description: String(r.description), status: r.status as TicketStatus, createdAt: String(r.created_at), transcript: Array.isArray(r.transcript) ? (r.transcript as StoredMessage[]) : [],
});

export function createSupabaseStore(db: SupabaseClient): EklavyaStore {
  return {
    async createConversation(c) {
      const { error } = await db.from("eklavya_conversations").insert({
        id: c.id, secret_hash: c.secretHash, name: c.name, email: c.email, phone: c.phone, school: c.school, role: c.role, topic: c.topic, messages: c.messages,
      });
      return !error;
    },
    async getConversation(id) {
      const { data, error } = await db.from("eklavya_conversations").select("*").eq("id", id).maybeSingle();
      return error || !data ? null : conv(data as Row);
    },
    async appendTurn(id, messages, dayKey, counts) {
      const { data, error } = await db.rpc("eklavya_append_turn", { p_id: id, p_messages: messages, p_day: dayKey, p_counts: counts });
      return !error && data === true;
    },
    async addStrike(id, lockNow) {
      const { data, error } = await db.rpc("eklavya_add_strike", { p_id: id, p_lock_now: lockNow });
      return error || data === null ? null : Number(data);
    },
    async setLive(id, code) {
      const { error } = await db.from("eklavya_conversations").update({ live_code: code, live_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", id);
      return !error;
    },
    async isBlocked(hashes) {
      const { data } = await db.from("eklavya_blocklist").select("contact_hash").in("contact_hash", hashes).limit(1);
      return Boolean(data && data.length);
    },
    async block(hashes, reason) {
      await db.from("eklavya_blocklist").upsert(hashes.map((h) => ({ contact_hash: h, reason })), { onConflict: "contact_hash", ignoreDuplicates: true });
    },
    async createTicket(t, windowSeconds) {
      const { data, error } = await db.rpc("eklavya_create_ticket", {
        p_ticket: {
          conversation_id: t.conversationId, idem_key: t.idemKey, fingerprint: t.fingerprint, name: t.name, email: t.email, phone: t.phone, school: t.school ?? "",
          category: t.category, priority: t.priority, subject: t.subject, description: t.description, transcript: t.transcript,
        },
        p_window_seconds: windowSeconds,
      });
      if (error || !data) throw new Error("ticket_not_saved");
      const r = data as Row;
      return { ticket: ticket(r), duplicate: r.duplicate === true };
    },
    async setNotify(id, notify) {
      await db.from("eklavya_tickets").update({ notify }).eq("id", id);
    },
    async listTickets(limit, status) {
      let q = db.from("eklavya_tickets").select("*").order("created_at", { ascending: false }).limit(limit);
      if (status) q = q.eq("status", status);
      const { data } = await q;
      return ((data ?? []) as Row[]).map(ticket);
    },
    async setTicketStatus(id, status) {
      const { error } = await db.from("eklavya_tickets").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
      return !error;
    },
  };
}

/** The store, or null when the server has no Supabase service credentials (the chat then says so instead of failing). */
export function getStore(): EklavyaStore | null {
  try {
    return createSupabaseStore(createAdminClient());
  } catch {
    return null;
  }
}
