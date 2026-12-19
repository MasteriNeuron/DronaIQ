import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import type { CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import { mapLibraryRpcError } from "./errors";
import {
  acquisitionReceiveSchema, acquisitionRequestSchema, adapterSetSchema, collectionCompleteSchema, copyAddSchema, copyStatusSchema, digitalLicenseSaveSchema,
  disputeOpenSchema, disputeResolveSchema, policyPatchSchema, purgeLoanSchema, stocktakeSchema, waiveFineSchema2,
} from "./workflow-schemas";

/**
 * Library workflows beyond basic circulation. Every method validates its input, then calls one database function; the function
 * re-checks the caller's role, tenant and borrower scope and applies the change in a single transaction.
 */
export function createLibraryWorkflows(db: SupabaseClient) {
  async function rpc<T = Record<string, unknown>>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw mapLibraryRpcError(error);
    return data as T;
  }
  const A = (a: CampusOpsActor, extra: Record<string, unknown> = {}) => ({ p_tenant_id: a.tenantId, p_actor_id: a.userId, ...extra });
  const rows = async <T,>(q: PromiseLike<{ data: T[] | null; error: { code?: string; message?: string } | null }>): Promise<T[]> => {
    const { data, error } = await q; if (error) throw new ApiError(500, "server_error"); return data ?? [];
  };

  return {
    // policy ----------------------------------------------------------------
    getPolicy: (a: CampusOpsActor) => rpc("library_policy_get_v1", A(a)),
    updatePolicy: (a: CampusOpsActor, input: unknown) => rpc("library_policy_update_v1", A(a, { p_patch: policyPatchSchema.parse(input) })),

    // copies and stock ------------------------------------------------------
    listCopies: (a: CampusOpsActor, bookId: string) => rows(db.from("library_copies").select("*").eq("tenant_id", a.tenantId).eq("book_id", bookId).order("accession_no")),
    addCopy: (a: CampusOpsActor, bookId: string, input: unknown) => {
      const p = copyAddSchema.parse(input);
      return rpc("library_copy_add_v1", A(a, { p_book_id: bookId, p_accession_no: p.accession_no, p_barcode: p.barcode ?? null, p_shelf_location: p.shelf_location ?? null }));
    },
    setCopyStatus: (a: CampusOpsActor, bookId: string, copyId: string, input: unknown) => {
      const p = copyStatusSchema.parse(input);
      return rpc("library_copy_set_status_v1", A(a, { p_book_id: bookId, p_copy_id: copyId, p_status: p.status, p_reason: p.reason }));
    },
    stocktake: (a: CampusOpsActor, bookId: string, input: unknown) => {
      const p = stocktakeSchema.parse(input);
      return rpc("library_stocktake_v1", A(a, { p_book_id: bookId, p_observed_accessions: p.observed_accessions }));
    },
    reconcileStock: (a: CampusOpsActor, bookId?: string) => rpc("library_reconcile_stock_v1", A(a, { p_book_id: bookId ?? null })),
    listDiscrepancies: (a: CampusOpsActor, status?: string) => {
      let q = db.from("library_stock_discrepancies").select("*").eq("tenant_id", a.tenantId).order("created_at", { ascending: false }).limit(200);
      if (status) q = q.eq("status", status);
      return rows(q);
    },
    ackDiscrepancy: (a: CampusOpsActor, id: string) => rpc("library_discrepancy_ack_v1", A(a, { p_discrepancy_id: id })),

    // loans -----------------------------------------------------------------
    renewLoan: (a: CampusOpsActor, loanId: string, idempotencyKey?: string) => rpc("library_renew_v1", A(a, { p_loan_id: loanId, p_idempotency_key: idempotencyKey ?? randomUUID() })),
    purgeLoan: (a: CampusOpsActor, loanId: string, input: unknown) => rpc("library_loan_purge_v1", A(a, { p_loan_id: loanId, p_reason: purgeLoanSchema.parse(input).reason })),
    expireReservations: (a: CampusOpsActor) => rpc<number>("library_expire_reservations_v1", { p_tenant_id: a.tenantId }),

    // fines -----------------------------------------------------------------
    waiveFine: (a: CampusOpsActor, loanId: string, input: unknown) => rpc("library_fine_waive_v1", A(a, { p_loan_id: loanId, p_reason: waiveFineSchema2.parse(input).fine_waiver_reason })),
    openDispute: (a: CampusOpsActor, loanId: string, input: unknown) => rpc("library_fine_dispute_open_v1", A(a, { p_loan_id: loanId, p_reason: disputeOpenSchema.parse(input).reason })),
    resolveDispute: (a: CampusOpsActor, disputeId: string, input: unknown) => {
      const p = disputeResolveSchema.parse(input);
      return rpc("library_fine_dispute_resolve_v1", A(a, { p_dispute_id: disputeId, p_accept: p.accept, p_note: p.note }));
    },
    listDisputes: (a: CampusOpsActor, status?: string) => {
      let q = db.from("library_fine_disputes").select("*").eq("tenant_id", a.tenantId).order("created_at", { ascending: false }).limit(200);
      if (status) q = q.eq("status", status);
      return rows(q);
    },
    requestCollection: (a: CampusOpsActor, loanId: string, idempotencyKey?: string) => rpc("library_fine_collection_request_v1", A(a, { p_loan_id: loanId, p_idempotency_key: idempotencyKey ?? `loan-fine-${loanId}` })),
    claimCollection: (a: CampusOpsActor) => rpc("library_fine_collection_claim_v1", A(a)),
    completeCollection: (a: CampusOpsActor, collectionId: string, input: unknown) => rpc("library_fine_collection_complete_v1", A(a, { p_collection_id: collectionId, p_fee_request_id: collectionCompleteSchema.parse(input).fee_request_id })),
    settleCollection: (a: CampusOpsActor, input: unknown) => rpc("library_fine_collection_settle_v1", A(a, { p_fee_request_id: collectionCompleteSchema.parse(input).fee_request_id })),

    // digital resources -----------------------------------------------------
    saveLicense: (a: CampusOpsActor, bookId: string, input: unknown) => {
      const p = digitalLicenseSaveSchema.parse(input);
      return rpc("library_digital_license_save_v1", A(a, { p_book_id: bookId, p_license_reference: p.license_reference, p_starts_on: p.starts_on, p_ends_on: p.ends_on ?? null, p_max_accesses: p.max_accesses_per_user_day, p_borrower_types: p.allowed_borrower_types }));
    },
    setLicenseActive: (a: CampusOpsActor, licenseId: string, active: boolean) => rpc("library_digital_license_set_active_v1", A(a, { p_license_id: licenseId, p_active: active })),
    listLicenses: (a: CampusOpsActor, bookId: string) => rows(db.from("library_digital_licenses").select("*").eq("tenant_id", a.tenantId).eq("book_id", bookId).order("created_at")),
    accessDigital: (a: CampusOpsActor, bookId: string) => rpc("library_digital_access_v1", A(a, { p_book_id: bookId })),

    // acquisition (Module 17) ----------------------------------------------
    requestAcquisition: (a: CampusOpsActor, input: unknown) => {
      const p = acquisitionRequestSchema.parse(input);
      return rpc("library_acquisition_request_v1", A(a, { p_indent_id: p.indent_id, p_items: p.items }));
    },
    receiveAcquisition: (a: CampusOpsActor, itemId: string, input: unknown) => {
      const p = acquisitionReceiveSchema.parse(input);
      return rpc("library_acquisition_receive_v1", A(a, { p_item_id: itemId, p_grn_line_id: p.goods_receipt_line_id, p_copies: p.copies, p_accessions: p.accession_numbers ?? null }));
    },
    listAcquisitions: (a: CampusOpsActor) => rows(db.from("library_acquisition_requests").select("*, library_acquisition_items(*)").eq("tenant_id", a.tenantId).order("created_at", { ascending: false }).limit(100)),

    // Module 25 no-dues -----------------------------------------------------
    noDues: (a: CampusOpsActor, studentId: string) => rpc("library_no_dues_v1", A(a, { p_student_id: studentId })),

    // adapters and outbox ---------------------------------------------------
    listAdapters: (a: CampusOpsActor) => rows(db.from("library_adapters").select("adapter_key,status,contract_version,note,updated_at").eq("tenant_id", a.tenantId)),
    setAdapter: (a: CampusOpsActor, key: string, input: unknown) => {
      const p = adapterSetSchema.parse(input);
      return rpc("library_adapter_set_v1", A(a, { p_key: key, p_status: p.status, p_contract_version: p.contract_version, p_config: p.config, p_note: p.note ?? null }));
    },
    dispatchOutbox: (a: CampusOpsActor) => rpc("library_outbox_dispatch_v1", { p_tenant_id: a.tenantId, p_limit: 100 }),
  };
}
export type LibraryWorkflows = ReturnType<typeof createLibraryWorkflows>;
