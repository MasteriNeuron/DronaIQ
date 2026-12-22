import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import { createLibraryCampusGate } from "./campus";
import { mapLibraryRpcError } from "./errors";
import {
  acquisitionReceiveSchema, acquisitionRequestSchema, adapterSetSchema, collectionCompleteSchema, collectionSettleSchema, copyAddSchema, copyStatusSchema, digitalLicenseSaveSchema,
  disputeOpenSchema, disputeResolveSchema, policyPatchSchema, purgeLoanSchema, stocktakeSchema, waiveFineSchema2,
} from "./workflow-schemas";

/**
 * Library workflows beyond basic circulation. Every method validates its input, then calls one database function; the function
 * re-checks the caller's role, tenant and borrower scope and applies the change in a single transaction.
 */
/** Functions that only read; every other function writes and gets a companion audit row that carries the caller's IP hash. */
const READ_ONLY_RPCS = new Set(["library_policy_get_v1", "library_no_dues_v1", "library_my_borrowers_v1", "library_search_v1"]);

/** Seconds a signed digital-resource link stays valid. */
export const DIGITAL_LINK_TTL_SECONDS = 120;

export interface LibraryWorkflowOptions {
  /** SHA-256 of the caller's IP. The library functions cannot see the request, and dpdp_audit_logs is append-only, so the IP hash is recorded in a companion audit row. */
  ipHash?: string;
  /** Creates a short-lived signed URL for a private storage object. Defaults to Supabase Storage using LIBRARY_STORAGE_BUCKET; returns null when no storage is configured. */
  signUrl?: (storageKey: string, ttlSeconds: number) => Promise<string | null>;
}

export function createLibraryWorkflows(db: SupabaseClient, opts: LibraryWorkflowOptions = {}) {
  async function rpc<T = Record<string, unknown>>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw mapLibraryRpcError(error);
    if (opts.ipHash && !READ_ONLY_RPCS.has(fn) && typeof args.p_tenant_id === "string") await companionAudit(fn, args);
    return data as T;
  }
  /** The change is already committed, so a failure to write the companion row is logged and not reported as a failed change. */
  async function companionAudit(fn: string, args: Record<string, unknown>) {
    try {
      await writeCampusAuditLog(db, {
        tenantId: args.p_tenant_id as string, actorUserId: (args.p_actor_id as string | undefined) ?? "00000000-0000-0000-0000-000000000000", actorRole: "library",
        action: `library.rpc.${fn.replace(/^library_/, "").replace(/_v1$/, "")}`, resourceType: "library", ipHash: opts.ipHash, metadata: { rpc: fn, companion: true },
      });
    } catch { console.error("library companion audit row was not written", fn); }
  }
  const defaultSign = async (key: string, ttl: number): Promise<string | null> => {
    const bucket = process.env.LIBRARY_STORAGE_BUCKET;
    if (!bucket) return null;
    const { data, error } = await db.storage.from(bucket).createSignedUrl(key, ttl);
    return error || !data?.signedUrl ? null : data.signedUrl;
  };
  const gate = createLibraryCampusGate(db);
  /**
   * Module 28: these lists read tables directly with the service key, so the campus rule is applied here to what comes back. School-wide people see every row
   * (including school-level ones); campus-scoped people see rows of their own campuses only; anyone else sees nothing.
   */
  async function inScope<T extends { campus_id?: string | null }>(a: CampusOpsActor, list: T[]): Promise<T[]> {
    const acc = await gate.access(a);
    if (acc.mode === "school_wide") return list;
    if (acc.mode === "scoped") return list.filter((r) => !!r.campus_id && acc.campus_ids.includes(r.campus_id));
    return [];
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
    listCopies: async (a: CampusOpsActor, bookId: string) => inScope(a, await rows<{ campus_id?: string | null }>(db.from("library_copies").select("*").eq("tenant_id", a.tenantId).eq("book_id", bookId).order("accession_no"))),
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
    listDiscrepancies: async (a: CampusOpsActor, status?: string) => {
      let q = db.from("library_stock_discrepancies").select("*").eq("tenant_id", a.tenantId).order("created_at", { ascending: false }).limit(200);
      if (status) q = q.eq("status", status);
      return inScope(a, await rows<{ campus_id?: string | null }>(q));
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
    listDisputes: async (a: CampusOpsActor, status?: string) => {
      let q = db.from("library_fine_disputes").select("*").eq("tenant_id", a.tenantId).order("created_at", { ascending: false }).limit(200);
      if (status) q = q.eq("status", status);
      return inScope(a, await rows<{ campus_id?: string | null }>(q));
    },
    requestCollection: (a: CampusOpsActor, loanId: string, idempotencyKey?: string) => rpc("library_fine_collection_request_v1", A(a, { p_loan_id: loanId, p_idempotency_key: idempotencyKey ?? `loan-fine-${loanId}` })),
    claimCollection: (a: CampusOpsActor) => rpc("library_fine_collection_claim_v1", A(a)),
    completeCollection: (a: CampusOpsActor, collectionId: string, input: unknown) => {
      const p = collectionCompleteSchema.parse(input);
      return rpc("library_fine_collection_complete_v1", A(a, { p_collection_id: collectionId, p_claim_token: p.claim_token, p_fee_request_id: p.fee_request_id }));
    },
    settleCollection: (a: CampusOpsActor, input: unknown) => rpc("library_fine_collection_settle_v1", A(a, { p_fee_request_id: collectionSettleSchema.parse(input).fee_request_id })),

    // digital resources -----------------------------------------------------
    saveLicense: (a: CampusOpsActor, bookId: string, input: unknown) => {
      const p = digitalLicenseSaveSchema.parse(input);
      return rpc("library_digital_license_save_v1", A(a, { p_book_id: bookId, p_license_reference: p.license_reference, p_starts_on: p.starts_on, p_ends_on: p.ends_on ?? null, p_max_accesses: p.max_accesses_per_user_day, p_borrower_types: p.allowed_borrower_types }));
    },
    setLicenseActive: (a: CampusOpsActor, licenseId: string, active: boolean) => rpc("library_digital_license_set_active_v1", A(a, { p_license_id: licenseId, p_active: active })),
    listLicenses: async (a: CampusOpsActor, bookId: string) => inScope(a, await rows<{ campus_id?: string | null }>(db.from("library_digital_licenses").select("*").eq("tenant_id", a.tenantId).eq("book_id", bookId).order("created_at"))),
    /**
     * Checks the licence, borrower and daily limit in the database, then returns a short-lived signed URL. The raw storage key is never returned.
     * When private storage or signing is not configured the call fails closed (503) and, because the database also checks the storage adapter first, no access is counted.
     */
    accessDigital: async (a: CampusOpsActor, bookId: string) => {
      const r = await rpc<{ book_id: string; license_id: string; storage_key: string | null }>("library_digital_access_v1", A(a, { p_book_id: bookId }));
      if (!r.storage_key) throw new ApiError(503, "dependency_unavailable", "The digital resource is not available");
      let url: string | null = null;
      try { url = await (opts.signUrl ?? defaultSign)(r.storage_key, DIGITAL_LINK_TTL_SECONDS); } catch { url = null; }
      if (!url) throw new ApiError(503, "dependency_unavailable", "Digital resource storage is not available");
      return { book_id: r.book_id, license_id: r.license_id, url, expires_in: DIGITAL_LINK_TTL_SECONDS };
    },

    // acquisition (Module 17) ----------------------------------------------
    requestAcquisition: (a: CampusOpsActor, input: unknown) => {
      const p = acquisitionRequestSchema.parse(input);
      return rpc("library_acquisition_request_v1", A(a, { p_indent_id: p.indent_id, p_items: p.items }));
    },
    receiveAcquisition: (a: CampusOpsActor, itemId: string, input: unknown) => {
      const p = acquisitionReceiveSchema.parse(input);
      return rpc("library_acquisition_receive_v1", A(a, { p_item_id: itemId, p_grn_line_id: p.goods_receipt_line_id, p_copies: p.copies, p_accessions: p.accession_numbers ?? null, p_idempotency_key: p.idempotency_key ?? null }));
    },
    listAcquisitions: async (a: CampusOpsActor) => inScope(a, await rows<{ campus_id?: string | null }>(db.from("library_acquisition_requests").select("*, library_acquisition_items(*)").eq("tenant_id", a.tenantId).order("created_at", { ascending: false }).limit(100))),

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
