import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import type { Role } from "@/lib/auth/rbac";
import type { Rpc } from "@/lib/db/rpc";
import { DOC_REF_RE } from "@/lib/modules/documents/schemas";
import { writeCampusAuditLog } from "@/lib/modules/campus-ops/shared";
import { m25DocumentResolver, type DocumentRefResolution, type DocumentRefResolver } from "@/lib/modules/inventory-procurement/service";
import { createLibraryCampusGate } from "./campus";
import {
  acquisitionCloseSchema, acquisitionProposeSchema, acquisitionReceiveInput, acquisitionsQuery, auditQuery, bookCampusSchema, dashboardQuery, digitalQuery, documentLinkInput, documentListQuery,
  finesQuery, loansQuery, lookupQuery, membersQuery, reportQuery, reservationsQuery,
} from "./desk-schemas";
import { mapLibraryRpcError } from "./errors";

type Any = ReturnType<typeof JSON.parse>;
export type Ctx = { tenantId: string; userId: string; role: Role };
const uuid = z.string().uuid();

/** A stored reference that is not a Module 25 one (older rows) may be a storage key or a private URL: it is never sent to the browser. */
const isM25Ref = (r: unknown): r is string => typeof r === "string" && DOC_REF_RE.test(r);

export interface LibraryDeskOptions {
  /** SHA-256 of the caller's IP. The library functions cannot see the request, and the audit table is append-only, so the IP goes in a companion row. */
  ipHash?: string;
  /** Resolves a stored `m25:doc:<id>` reference as the person asking. Defaults to Module 25's own service, in process. */
  documents?: DocumentRefResolver;
}

/**
 * The library's read models and the workflows that join it to the rest of the school: campus scope (Module 28), procurement (Module 17),
 * notifications (Module 18) and documents (Module 25). Every method makes one database call (plus Module 25's own check for documents); the database
 * decides who may see or change what, and this layer only validates input, maps errors and keeps storage keys and database text away from the browser.
 */
export function createLibraryDesk(db: Rpc, opts: LibraryDeskOptions = {}) {
  const gate = createLibraryCampusGate(db);
  const docs = opts.documents ?? m25DocumentResolver;

  async function call<T = Any>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw mapLibraryRpcError(error);
    return data as T;
  }
  const A = (c: Ctx, extra: Record<string, unknown> = {}) => ({ p_tenant_id: c.tenantId, p_actor_id: c.userId, ...extra });

  /** The change is already committed, so a failure to write the companion row is logged and never reported as a failed change. */
  async function companion(c: Ctx, action: string, resourceType: string, resourceId?: string) {
    const client = db as unknown as { from?: unknown };
    if (!opts.ipHash || typeof client.from !== "function") return;
    try { await writeCampusAuditLog(db as never, { tenantId: c.tenantId, actorUserId: c.userId, actorRole: c.role, action, resourceType, resourceId, ipHash: opts.ipHash, metadata: { companion: true } }); }
    catch { console.error("library companion audit row was not written", action); }
  }

  async function currentFinancialYear(c: Ctx): Promise<string> {
    const years = await call<Any[]>("fin_years_list", { p_tenant_id: c.tenantId });
    const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
    const y = (years ?? []).find((x: Any) => x.starts_on <= today && today <= x.ends_on) ?? (years ?? [])[0];
    if (!y) throw new ApiError(404, "not_found", "no financial year has been set up");
    return y.id as string;
  }

  return {
    campuses: (c: Ctx) => gate.choices(c),
    /** The people this person may borrow for (themself, or the children verified for a guardian). */
    me: (c: Ctx) => call("library_me_v1", A(c)),

    // ---- read models --------------------------------------------------------------------------------------------------------------------------------
    dashboard: (c: Ctx, raw: unknown) => { const q = dashboardQuery.parse(raw ?? {}); return call("library_dashboard_v1", A(c, { p_campus: q.campus_id ?? null })); },
    loans: (c: Ctx, raw: unknown) => {
      const q = loansQuery.parse(raw ?? {});
      return call("library_loans_v1", A(c, { p_status: q.status ?? null, p_overdue: q.overdue ?? false, p_q: q.q ?? null, p_campus: q.campus_id ?? null, p_book_id: q.book_id ?? null, p_limit: q.limit, p_offset: q.offset }));
    },
    reservations: (c: Ctx, raw: unknown) => {
      const q = reservationsQuery.parse(raw ?? {});
      return call("library_reservations_v1", A(c, { p_status: q.status ?? null, p_book_id: q.book_id ?? null, p_campus: q.campus_id ?? null, p_limit: q.limit, p_offset: q.offset }));
    },
    copies: (c: Ctx, bookId: string) => call("library_copies_v1", A(c, { p_book_id: uuid.parse(bookId) })),
    lookupCopy: (c: Ctx, raw: unknown) => call("library_copy_lookup_v1", A(c, { p_code: lookupQuery.parse(raw).code })),
    bookDetail: (c: Ctx, bookId: string) => call("library_book_detail_v1", A(c, { p_book_id: uuid.parse(bookId) })),
    members: (c: Ctx, raw: unknown) => {
      const q = membersQuery.parse(raw ?? {});
      return call("library_members_v1", A(c, { p_type: q.type, p_q: q.q ?? null, p_campus: q.campus_id ?? null, p_limit: q.limit, p_offset: q.offset }));
    },
    member: (c: Ctx, type: string, id: string) => {
      if (type !== "student" && type !== "staff") throw new ApiError(422, "invalid_value", "type must be student or staff");
      return call("library_member_v1", A(c, { p_type: type, p_id: uuid.parse(id) }));
    },
    fines: (c: Ctx, raw: unknown) => {
      const q = finesQuery.parse(raw ?? {});
      return call("library_fines_v1", A(c, { p_status: q.status, p_campus: q.campus_id ?? null, p_limit: q.limit, p_offset: q.offset }));
    },
    digital: (c: Ctx, raw: unknown) => { const q = digitalQuery.parse(raw ?? {}); return call("library_digital_v1", A(c, { p_campus: q.campus_id ?? null })); },
    report: (c: Ctx, raw: unknown) => {
      const q = reportQuery.parse(raw ?? {});
      return call("library_report_v1", A(c, { p_kind: q.kind, p_from: q.from ?? null, p_to: q.to ?? null, p_campus: q.campus_id ?? null }));
    },
    audit: (c: Ctx, raw: unknown) => {
      const q = auditQuery.parse(raw ?? {});
      return call("library_audit_list_v1", A(c, { p_filters: { action: q.action, from: q.from, to: q.to, limit: q.limit, offset: q.offset } }));
    },

    // ---- books and campus ---------------------------------------------------------------------------------------------------------------------------
    /** Assign a school-level book to a campus, once (a school manager's decision). Its copies and open records follow it. */
    async setBookCampus(c: Ctx, bookId: string, raw: unknown) {
      const input = bookCampusSchema.parse(raw);
      const r = await call("library_book_campus_set_v1", A(c, { p_book_id: uuid.parse(bookId), p_campus: input.campus_id }));
      await companion(c, "library.book.campus_set", "library_books", bookId);
      return r;
    },

    // ---- acquisition through Module 17 ---------------------------------------------------------------------------------------------------------------
    acquisitions: {
      list: (c: Ctx, raw: unknown) => {
        const q = acquisitionsQuery.parse(raw ?? {});
        return call("library_acquisitions_v1", A(c, { p_status: q.status ?? null, p_limit: q.limit, p_offset: q.offset }));
      },
      /** Raise the purchase indent for these books. Module 17 creates, numbers, budget-checks and approves it; the library only keeps the link. */
      async propose(c: Ctx, raw: unknown) {
        const input = acquisitionProposeSchema.parse(raw);
        const campus = await gate.chooseCampus(c, input.campus_id ?? null);
        const { campus_id: _ignored, ...data } = input; void _ignored;
        // Like Module 17's own indent form, the school's current financial year is used unless one is chosen.
        const fy = data.financial_year_id ?? await currentFinancialYear(c);
        const r = await call("library_acquisition_propose_v1", A(c, { p_campus: campus, p_data: { ...data, financial_year_id: fy } }));
        await companion(c, "library.acquisition.proposed", "library_acquisition_requests", r?.id);
        return r;
      },
      receivable: async (c: Ctx, itemId: string) => { await gate.assertRead(c, "acquisition_item", uuid.parse(itemId)); return call("library_acquisition_receivable_v1", A(c, { p_item_id: itemId })); },
      /** Accepted goods only, in as many steps as the delivery needs. Retrying a step with the same key never adds the copies twice. */
      async receive(c: Ctx, itemId: string, raw: unknown) {
        const input = acquisitionReceiveInput.parse(raw);
        await gate.assert(c, "acquisition_item", uuid.parse(itemId), true);
        const r = await call("library_acquisition_receive_v1", A(c, { p_item_id: itemId, p_grn_line_id: input.goods_receipt_line_id, p_copies: input.copies, p_accessions: input.accession_numbers ?? null, p_idempotency_key: input.idempotency_key ?? randomUUID() }));
        if (!r?.replayed) await companion(c, "library.acquisition.received", "library_acquisition_receipts", r?.id);
        return r;
      },
      async close(c: Ctx, requestId: string, raw: unknown) {
        const input = acquisitionCloseSchema.parse(raw);
        await gate.assert(c, "acquisition", uuid.parse(requestId), true);
        const r = await call("library_acquisition_close_v1", A(c, { p_request_id: requestId, p_reason: input.reason }));
        await companion(c, "library.acquisition.closed", "library_acquisition_requests", requestId);
        return r;
      },
    },

    // ---- documents (Module 25) ----------------------------------------------------------------------------------------------------------------------
    documents: {
      list: async (c: Ctx, raw: unknown) => {
        const q = documentListQuery.parse(raw);
        const items = await call<Any[]>("library_document_links_list_v1", A(c, { p_entity_type: q.entity_type, p_entity_id: q.entity_id }));
        return {
          items: await Promise.all((items ?? []).map(async (row: Any) => {
            const { document_ref: ref, ...rest } = row;
            if (!isM25Ref(ref)) return { ...rest, ref_kind: "legacy", available: false, reason: "unsupported_reference", document: null };
            // Module 25 decides: a document the person may not see, a revoked certificate or a deleted one all come back as unavailable.
            const d = await docs.resolve(c, ref).catch(() => ({ resolved: false, reason: "unavailable" }) as DocumentRefResolution);
            return { ...rest, document_ref: ref, ref_kind: "m25", available: d.resolved, reason: d.resolved ? undefined : d.reason, can_download: d.can_download ?? false, certificate_revoked: d.certificate_revoked ?? false, document: d.resolved ? d.document ?? null : null };
          })),
        };
      },
      add: async (c: Ctx, raw: unknown) => {
        const input = documentLinkInput.parse(raw);
        // The person must be able to see the document they are linking: a reference to someone else's private file is refused, not stored.
        const d = await docs.resolve(c, input.document_ref);
        if (!d.resolved) throw new ApiError(422, "document_unavailable", "that document does not exist or you may not use it");
        const r = await call("library_document_link_v1", A(c, { p_data: input }));
        await companion(c, "library.document.linked", "library_document_links", r?.id);
        return r;
      },
      remove: async (c: Ctx, linkId: string) => {
        const r = await call("library_document_unlink_v1", A(c, { p_link_id: uuid.parse(linkId) }));
        await companion(c, "library.document.unlinked", "library_document_links", linkId);
        return r;
      },
    },

    // ---- notifications (Module 18) ------------------------------------------------------------------------------------------------------------------
    notifications: {
      /**
       * Queues the day's overdue and due-soon digests and the licence-ending notices as `comms.notify.requested` events. Module 18's worker delivers them;
       * nothing is sent from here. Safe to run more than once a day: each borrower's digest has a per-day key.
       */
      async run(c: Ctx, raw: { today?: string } = {}) {
        if (!["super_admin", "principal", "admin_staff"].includes(c.role)) throw new ApiError(403, "forbidden");
        const today = raw.today && /^\d{4}-\d{2}-\d{2}$/.test(raw.today) ? raw.today : undefined;
        const t = { p_tenant_id: c.tenantId, ...(today ? { p_today: today } : {}) };
        const overdue = await call("library_notify_overdue_v1", t);
        const dueSoon = await call("library_notify_due_soon_v1", t);
        const licences = await call("library_notify_licenses_v1", t);
        const expired = await call("library_expire_reservations_v1", { p_tenant_id: c.tenantId });
        await companion(c, "library.notifications.run", "library");
        return { overdue, due_soon: dueSoon, licences, reservations_expired: expired };
      },
    },
  };
}
export type LibraryDesk = ReturnType<typeof createLibraryDesk>;
