/**
 * Edges of Module 2. Each is a versioned contract owned by another module; the defaults below FAIL CLOSED (they report "unavailable" and never pretend).
 * Module 2 never stores files, takes money, creates students or sends messages itself.
 */

/** Module 25 owns documents. Module 2 keeps only an opaque reference and asks whether it is a real, scanned, tenant-owned document. */
export type DocumentState = "available" | "missing" | "quarantined" | "source_unavailable";
export interface DocumentPort { readonly contract: "documents.reference.v1"; check(i: { tenantId: string; documentRef: string }): Promise<{ state: DocumentState }> }
export const unavailableDocuments: DocumentPort = { contract: "documents.reference.v1", check: async () => ({ state: "source_unavailable" }) };

/** Module 11 owns demands, collections and payments. Module 2 asks for an order and learns the verified result; it never handles card data. */
export type PaymentState = "paid" | "pending" | "failed" | "source_unavailable";
export interface PaymentsPort {
  readonly contract: "fees.application_fee.v1";
  createOrder(i: { tenantId: string; chargeId: string; amountPaise: number; reference: string }): Promise<{ state: "created"; orderRef: string } | { state: "source_unavailable" }>;
  verify(i: { tenantId: string; orderRef: string }): Promise<{ state: PaymentState; paymentRef?: string; amountPaise?: number }>;
}
export const unavailablePayments: PaymentsPort = { contract: "fees.application_fee.v1", createOrder: async () => ({ state: "source_unavailable" }), verify: async () => ({ state: "source_unavailable" }) };

/** Module 3 owns the canonical student and the enrolment. The hand-off payload carries provisional guardian details only; Module 4 verifies them. */
export interface AdmissionHandoff { contract: string; application_id: string; application_no: string; academic_session_id: string; class_id: string; seat_category: string; applicant: Record<string, unknown>; guardians: Record<string, unknown>[] }
export type HandoffResult = { state: "enrolled"; studentId: string } | { state: "rejected"; reason: string } | { state: "source_unavailable" };
export interface SisHandoffPort { readonly contract: "sis.admission_handoff.v1"; enrol(i: { tenantId: string; idempotencyKey: string; handoff: AdmissionHandoff }): Promise<HandoffResult> }
export const unavailableSis: SisHandoffPort = { contract: "sis.admission_handoff.v1", enrol: async () => ({ state: "source_unavailable" }) };

/** Module 18 owns delivery, consent and templates. Module 2 names a template and its parameters; the recipient is resolved by Module 18. */
export type SendResult = { state: "sent" } | { state: "skipped"; reason: string } | { state: "failed"; permanent: boolean; reason: string } | { state: "source_unavailable" };
export interface CommsPort { readonly contract: "comms.template_send.v1"; send(i: { tenantId: string; templateKey: string; applicationId: string | null; leadId: string | null; params: Record<string, unknown>; idempotencyKey: string }): Promise<SendResult> }
export const unavailableComms: CommsPort = { contract: "comms.template_send.v1", send: async () => ({ state: "source_unavailable" }) };

export interface AdmissionsPorts { documents: DocumentPort; payments: PaymentsPort; sis: SisHandoffPort; comms: CommsPort }
export const failClosedPorts = (): AdmissionsPorts => ({ documents: unavailableDocuments, payments: unavailablePayments, sis: unavailableSis, comms: unavailableComms });
