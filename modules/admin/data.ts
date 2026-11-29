import { call, RpcError, SQLSTATE, type Rpc } from "@/lib/db/rpc";
import { composeDigest, type PulseSnapshot, type TransportSummary } from "@/modules/principal-pulse/digest";

export interface InvoiceRow { id: string; invoice_no: string; student_id: string; student_name: string; class_label: string; section: string | null; period_label: string; due_date: string; balance_paise: number; status: string; days_overdue: number; promise_date: string | null }
export interface FeeOverview {
  totals: { open_paise: number; open_count: number; overdue_paise: number; overdue_count: number };
  invoices: InvoiceRow[]; recent_payments: { id: string; student_name: string; amount_paise: number; method: string; received_at: string }[];
  collect: { vpa: string | null; payee_name: string | null };
}
export interface TallyOverview {
  counts: { pending: number; leased: number; done: number; dead: number };
  connectors: { id: string; name: string; status: string; key_version: number; agent_version: string | null; last_seen_at: string | null; created_at: string }[];
  items: { id: string; seq: number; kind: string; status: "pending" | "leased" | "done" | "dead"; attempts: number; last_error: string | null; created_at: string; done_at: string | null }[];
}
export interface LeadRow { id: string; parent_name: string; phone: string; child_name: string; class_applying: string; source: string; stage: string; stage_changed_at: string; visit_at: string | null; created_at: string }
export interface DisclosureRow { id: string; section: string; item_key: string; label: string; value: string | null; document_url: string | null; self_attested: boolean; issued_on: string | null; display_order: number; expires_on: string | null; days_left: number | null }
export interface DpdpOverview {
  notices: { id: string; purpose: string; version: number; summary: string; published_at: string }[];
  students: { id: string; full_name: string; class_label: string; section: string | null; dob: string | null; consent: Record<string, boolean> }[];
  age18: { id: string; full_name: string; class_label: string; turns_18_on: string }[];
  apaar: { counts: Record<string, number>; archive: { student_id: string; full_name: string; class_label: string; flag: string; recorded_at: string }[] };
  breaches: { id: string; detected_at: string; summary: string; data_categories: string[]; affected_count: number | null; status: string; board_deadline_at: string; board_notified_at: string | null; hours_left: number }[];
  erasures_due: number;
}
export interface WhatsappOverview {
  account: { waba_id: string; phone_number_id: string; display_phone: string | null; status: string; verified_at: string | null } | null;
  balance_paise: number;
  preferences: { event_type: string; audience: string; channel: string; enabled: boolean; template_key: string | null; recipient_phone: string | null }[];
  logs: { id: string; category: string; event_type: string | null; template_name: string | null; recipient_last4: string | null; status: string; cost_paise: number; charged: boolean; created_at: string }[];
}
export interface BridgesOverview { devices: { id: string; serial_number: string; name: string; status: string; key_version: number; firmware: string | null; last_seen_at: string | null }[]; punches_today: number }
export interface TransportOverview {
  summary: TransportSummary & { vehicles: { reg_no: string; contractor: string | null; issues: string[] }[] };
  vehicles: { id: string; reg_no: string; contractor_name: string | null; route_label: string | null; seats: number | null }[];
  staff: { id: string; role: string; full_name: string; gender: string; vehicle_id: string | null; heavy_vehicle_since: string | null }[];
  documents: { id: string; doc_type: string; vehicle_id: string | null; staff_id: string | null; subject: string; expires_on: string; days_left: number }[];
  partners: { id: string; name: string; status: string; key_version: number; last_seen_at: string | null }[];
}

/** Treats "plugin not enabled" as "section absent" so one lapsed module never breaks a whole page. */
async function optional<T>(p: Promise<T>): Promise<T | null> {
  try { return await p; } catch (e) { if (e instanceof RpcError && e.code === SQLSTATE.notEntitled) return null; throw e; }
}

/** Every read is bound to ONE tenant at construction: there is no way to ask this object about another school. */
export function createAdminData(db: Rpc, tenantId: string) {
  const t = { p_tenant_id: tenantId };
  return {
    fees: (filter: string, asOf: string) => call<FeeOverview>(db, "admin_fee_overview", { ...t, p_filter: filter, p_as_of: asOf }),
    tally: () => optional(call<TallyOverview>(db, "admin_tally_overview", t)),
    leads: () => call<LeadRow[]>(db, "admin_leads", t),
    cbse: (asOf: string) => optional(call<DisclosureRow[]>(db, "admin_cbse_overview", { ...t, p_as_of: asOf })),
    dpdp: (asOf: string) => optional(call<DpdpOverview>(db, "admin_dpdp_overview", { ...t, p_as_of: asOf })),
    whatsapp: () => optional(call<WhatsappOverview>(db, "admin_whatsapp_overview", t)),
    bridges: () => optional(call<BridgesOverview>(db, "admin_bridges_overview", t)),
    transport: (asOf: string) => optional(call<TransportOverview>(db, "admin_transport_overview", { ...t, p_as_of: asOf })),
    attendance: () => call<{ student_id: string; full_name: string; class_label: string; section: string | null; absent_days: number }[]>(db, "admin_attendance_anomalies", t),
    /** Command Centre: the live Pulse snapshot + the 5-line digest built from it, only for schools that run Principal Pulse. */
    async pulse(asOf: string) {
      const snapshot = await optional(call<PulseSnapshot>(db, "principal_pulse_snapshot", { ...t, p_as_of: asOf }));
      if (!snapshot) return null;
      const transport = await optional(call<TransportSummary>(db, "transport_compliance_summary", { ...t, p_as_of: asOf }));
      return { snapshot, transport, lines: composeDigest(snapshot, transport) };
    },
  };
}
export type AdminData = ReturnType<typeof createAdminData>;
