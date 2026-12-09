/** Feedback and complaints desk: states, deadlines and routing. Pure functions. */
export const TICKET_KINDS = ["complaint", "feedback", "suggestion", "appreciation"] as const;
export type TicketKind = (typeof TICKET_KINDS)[number];

export const TICKET_CATEGORIES = ["academics", "teacher_conduct", "fees", "transport", "facilities", "food", "safety", "bullying", "administration", "other"] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const TICKET_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const TICKET_STATUSES = ["open", "acknowledged", "in_progress", "resolved", "closed", "rejected"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

/** Safety and bullying go straight to the principal and are never shown to the class teacher or the named staff member. */
export const CONFIDENTIAL_CATEGORIES: readonly TicketCategory[] = ["safety", "bullying", "teacher_conduct"];
export const isConfidential = (c: TicketCategory) => CONFIDENTIAL_CATEGORIES.includes(c);

/** Hours to resolve by priority. Defaults a school can change later. */
export const SLA_HOURS: Record<TicketPriority, number> = { urgent: 4, high: 24, normal: 72, low: 168 };

export function formatTicketNo(ymd: string, seq: number): string {
  return `FB/${ymd}/${String(Math.max(1, Math.floor(seq))).padStart(3, "0")}`;
}

/** Safety-type complaints are at least "high" no matter what the form says. */
export function effectivePriority(kind: TicketKind, category: TicketCategory, requested: TicketPriority): TicketPriority {
  if (kind !== "complaint") return requested === "urgent" ? "normal" : requested;
  if (category === "safety" || category === "bullying") return "urgent";
  return requested;
}

export function dueAt(createdAt: Date, priority: TicketPriority): Date {
  return new Date(createdAt.getTime() + SLA_HOURS[priority] * 3_600_000);
}

const NEXT: Record<TicketStatus, TicketStatus[]> = {
  open: ["acknowledged", "in_progress", "rejected"],
  acknowledged: ["in_progress", "resolved", "rejected"],
  in_progress: ["resolved", "rejected"],
  resolved: ["closed", "in_progress"], // the parent can say "not fixed", which reopens it
  closed: [],
  rejected: [],
};

export function transitionTicket(from: TicketStatus, to: TicketStatus): { ok: true } | { ok: false; reason: string } {
  return NEXT[from].includes(to) ? { ok: true } : { ok: false, reason: `cannot move from ${from} to ${to}` };
}

export type Escalation = "none" | "due_soon" | "overdue" | "escalated_to_principal";

/** due_soon in the last 25% of the window; overdue past it; escalated when more than half the window again has gone by. */
export function escalationLevel(t: { status: TicketStatus; created_at: string; due_at: string }, now: Date): Escalation {
  if (t.status === "resolved" || t.status === "closed" || t.status === "rejected") return "none";
  const due = Date.parse(t.due_at);
  const start = Date.parse(t.created_at);
  const window = Math.max(1, due - start);
  const n = now.getTime();
  if (n > due + window / 2) return "escalated_to_principal";
  if (n > due) return "overdue";
  if (n > due - window / 4) return "due_soon";
  return "none";
}

/** Who may read a ticket: the author, the principal and admins always; the class teacher and others only if it is not confidential. */
export function canReadTicket(opts: { role: string; isAuthor: boolean; category: TicketCategory }): boolean {
  if (opts.isAuthor) return true;
  if (["super_admin", "principal"].includes(opts.role)) return true;
  if (isConfidential(opts.category)) return false;
  return opts.role === "admin_staff";
}
