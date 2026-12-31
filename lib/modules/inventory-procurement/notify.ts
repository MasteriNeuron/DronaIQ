import { call, type Rpc } from "@/lib/db/rpc";

/**
 * Template keys this module asks Module 18 (Communication) to deliver. Module 17 only writes the `comms.notify.requested` event;
 * Module 18 owns the templates, channels, consent and delivery. A template Module 18 has not seeded is suppressed there as `template_missing`.
 */
export const NOTIFY_TEMPLATES = {
  indentPending: "procurement.indent_pending",
  indentDecided: "procurement.indent_decided",
  poPending: "procurement.po_pending",
  poApproved: "procurement.po_approved",
  grnRejection: "procurement.grn_rejection",
  invoiceDiscrepancy: "procurement.invoice_discrepancy",
  exceptionPending: "procurement.exception_pending",
  adjustmentPending: "inventory.adjustment_pending",
  adjustmentDecided: "inventory.adjustment_decided",
} as const;
export type NotifyTemplate = (typeof NOTIFY_TEMPLATES)[keyof typeof NOTIFY_TEMPLATES];

export const APPROVER_ROLES = ["principal", "super_admin"] as const;

export interface NotifySpec {
  tenantId: string;
  template: NotifyTemplate;
  /** Everyone holding one of these roles in the school (active members only). */
  roles?: readonly string[];
  /** Specific people, for example the person who raised the request. */
  userIds?: readonly (string | null | undefined)[];
  /** The person who just acted is never notified of their own action. */
  excludeUserId?: string;
  variables?: Record<string, string | number | null | undefined>;
  /** The record the request is about. Role-based recipients are then limited to managers allowed at its campus (Module 28); people named in `userIds` are kept. */
  scope?: { kind: "indent" | "exception" | "purchase_order" | "grn" | "invoice" | "adjustment"; id: string | null | undefined };
  /** One event per business fact: the same key is a no-op the second time. */
  dedupeKey: string;
  /** Called with a failure so the caller can log it; never rethrown. */
  onError?: (e: unknown) => void;
}

/** Asks Module 18 to notify people. Best effort: a failure here must never fail the stock or purchase action that already succeeded. */
export async function notify(db: Rpc, s: NotifySpec): Promise<{ emitted: boolean; recipients: number } | null> {
  try {
    const vars: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(s.variables ?? {})) if (v !== null && v !== undefined) vars[k] = v;
    const ids = (s.userIds ?? []).filter((x): x is string => typeof x === "string" && x.length > 0);
    if (s.scope?.id && s.roles?.length) {
      return await call<{ emitted: boolean; recipients: number }>(db, "proc_notify_scoped_v1", {
        p_tenant_id: s.tenantId, p_template_key: s.template, p_roles: [...s.roles], p_user_ids: ids.length ? ids : null,
        p_exclude_user: s.excludeUserId ?? null, p_variables: vars, p_dedupe_key: s.dedupeKey, p_kind: s.scope.kind, p_id: s.scope.id,
      });
    }
    return await call<{ emitted: boolean; recipients: number }>(db, "proc_notify_v1", {
      p_tenant_id: s.tenantId, p_template_key: s.template, p_roles: s.roles?.length ? [...s.roles] : null, p_user_ids: ids.length ? ids : null,
      p_exclude_user: s.excludeUserId ?? null, p_variables: vars, p_dedupe_key: s.dedupeKey,
    });
  } catch (e) {
    s.onError?.(e);
    return null;
  }
}
