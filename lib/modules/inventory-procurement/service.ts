import { z } from "zod";
import { call, type Rpc } from "@/lib/db/rpc";
import type { TenantContext } from "@/lib/auth/rbac";
import { ApiError } from "@/lib/api/errors";
import { createCampusGate, type CampusKind } from "./campus";
import { DOC_REF_RE } from "@/lib/modules/documents/schemas";

type Any = ReturnType<typeof JSON.parse>;
type Ctx = Pick<TenantContext, "tenantId" | "userId" | "role">;

const uuid = z.string().uuid();
const page = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).max(1_000_000).default(0) });

export const DOC_ENTITIES = ["indent", "quotation", "purchase_order", "grn", "invoice", "asset"] as const;
export const DOC_KINDS = ["quotation", "purchase_order", "delivery_challan", "invoice", "inspection_report", "warranty", "photo", "other"] as const;

export const documentLinkInput = z.object({
  entity_type: z.enum(DOC_ENTITIES), entity_id: uuid, doc_kind: z.enum(DOC_KINDS).default("other"),
  label: z.string().trim().min(1).max(160),
  /** A Module 25 reference, `m25:doc:<id>`. Storage keys and URLs are not accepted: Module 25 owns the file and who may open it. */
  document_ref: z.string().trim().regex(DOC_REF_RE, "use a Module 25 document reference (m25:doc:<id>)"),
}).strict();

export const auditQuery = z.object({ scope: z.enum(["all", "inventory", "procurement", "assets"]).default("all"), resource_id: z.string().trim().max(80).optional() }).merge(page);

/** What Module 25 says about a stored document reference, for the person asking. Only Module 25 decides who may see a document. */
export interface DocumentRefResolution {
  resolved: boolean; reason?: string; can_download?: boolean; certificate_revoked?: boolean;
  document?: { id: string; title: string; category: string; status: string; ref: string; expires_on: string | null; current: { version_no: number; mime_type: string; size_bytes: number; original_filename: string } | null } & Record<string, unknown>;
}
export interface DocumentRefResolver { resolve(c: Ctx, ref: string): Promise<DocumentRefResolution> }

/** The production resolver: Module 25's own service, in the same process, with the same permission checks and audit entry as `POST /api/v1/documents/resolve`. */
export const m25DocumentResolver: DocumentRefResolver = {
  async resolve(c, ref) {
    const m = await import("@/lib/modules/documents/server");
    return (await m.documentsService().resolveRef({ tenantId: c.tenantId, userId: c.userId }, ref)) as DocumentRefResolution;
  },
};

const ENTITY_KIND = { indent: "indent", quotation: "quotation", purchase_order: "purchase_order", grn: "grn", invoice: "invoice", asset: "asset" } as const satisfies Record<(typeof DOC_ENTITIES)[number], CampusKind>;

/** A stored reference that is not a Module 25 one (older rows) may be a storage key or a private URL: it is never sent to the browser. */
const isM25Ref = (r: unknown): r is string => typeof r === "string" && DOC_REF_RE.test(r);

/** Read models and the document-reference links for the inventory and procurement screens. Writes here only link references; money and stock stay in their own modules. */
export function createInventoryProcurementService(db: Rpc, deps: { documents?: DocumentRefResolver } = {}) {
  const gate = createCampusGate(db);
  const docs = deps.documents ?? m25DocumentResolver;
  return {
    summary: (c: Ctx) => call<Any>(db, "m17_proc_summary_v1", { p_tenant_id: c.tenantId, p_actor: c.userId }),
    grns: async (c: Ctx, raw: unknown) => {
      const q = page.extend({ po_id: uuid.optional() }).parse(raw ?? {});
      if (q.po_id) await gate.assertRead(c, "purchase_order", q.po_id);
      const fetch = (limit: number, offset: number) => call<Any>(db, "proc_grns_list_v1", { p_tenant_id: c.tenantId, p_po_id: q.po_id ?? null, p_limit: limit, p_offset: offset });
      if ((await gate.visible(c, "grn")) === null) return fetch(q.limit, q.offset);
      const r = await gate.page<Any>(c, "grn", async (limit, offset) => (await fetch(limit, offset)).items ?? [], { limit: q.limit, offset: q.offset });
      return { total: r.total, items: r.items, truncated: r.truncated };
    },
    auditTrail: (c: Ctx, raw: unknown) => {
      const q = auditQuery.parse(raw ?? {});
      return call<Any>(db, "m17_audit_trail_v1", { p_tenant_id: c.tenantId, p_actor: c.userId, p_scope: q.scope, p_resource_id: q.resource_id ?? null, p_limit: q.limit, p_offset: q.offset });
    },
    capitalizableLines: async (c: Ctx) => {
      const r = await call<Any>(db, "asset_capitalizable_lines_v1", { p_tenant_id: c.tenantId, p_limit: 100 });
      return { ...r, items: await gate.filter(c, "purchase_order", r.items ?? [], "po_id") };
    },
    documents: {
      list: async (c: Ctx, raw: unknown) => {
        const q = z.object({ entity_type: z.enum(DOC_ENTITIES), entity_id: uuid }).parse(raw);
        await gate.assertRead(c, ENTITY_KIND[q.entity_type], q.entity_id);
        const r = await call<Any>(db, "proc_document_links_list_v1", { p_tenant_id: c.tenantId, p_entity_type: q.entity_type, p_entity_id: q.entity_id });
        const rows = await gate.filter(c, "document_link", (r.items ?? []) as Any[]);
        const items = await Promise.all(rows.map(async (row: Any) => {
          const { document_ref: ref, ...rest } = row;
          if (!isM25Ref(ref)) return { ...rest, ref_kind: "legacy", available: false, reason: "unsupported_reference", document: null };
          // Module 25 decides: a document the person may not see, a revoked certificate for a non-office role, or a deleted one all come back as unavailable.
          const d = await docs.resolve(c, ref).catch(() => ({ resolved: false, reason: "unavailable" }) as DocumentRefResolution);
          return { ...rest, document_ref: ref, ref_kind: "m25", available: d.resolved, reason: d.resolved ? undefined : d.reason, can_download: d.can_download ?? false,
                   certificate_revoked: d.certificate_revoked ?? false, document: d.resolved ? d.document ?? null : null };
        }));
        const campus_code = await call<string>(db, "m17_entity_campus_code_v1", { p_tenant: c.tenantId, p_entity_type: q.entity_type, p_entity_id: q.entity_id });
        return { items, campus_code };
      },
      add: async (c: Ctx, raw: unknown) => {
        const input = documentLinkInput.parse(raw);
        await gate.assert(c, ENTITY_KIND[input.entity_type], input.entity_id, true);
        // The person must be able to see the document they are linking: a reference to someone else's private file is refused, not stored.
        const d = await docs.resolve(c, input.document_ref);
        if (!d.resolved) throw new ApiError(422, "document_unavailable", "that document does not exist or you may not use it");
        return call<Any>(db, "proc_document_link_add_v1", { p_tenant_id: c.tenantId, p_actor: c.userId, p_data: input });
      },
      remove: async (c: Ctx, linkId: string) => {
        await gate.assert(c, "document_link", uuid.parse(linkId), true);
        return call<Any>(db, "proc_document_link_remove_v1", { p_tenant_id: c.tenantId, p_actor: c.userId, p_link_id: linkId });
      },
    },
  };
}
export type InventoryProcurementService = ReturnType<typeof createInventoryProcurementService>;
