import { z } from "zod";
import { call, type Rpc } from "@/lib/db/rpc";
import type { TenantContext } from "@/lib/auth/rbac";

type Any = ReturnType<typeof JSON.parse>;
type Ctx = Pick<TenantContext, "tenantId" | "userId" | "role">;

const uuid = z.string().uuid();
const page = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).max(1_000_000).default(0) });

export const DOC_ENTITIES = ["indent", "quotation", "purchase_order", "grn", "invoice", "asset"] as const;
export const DOC_KINDS = ["quotation", "purchase_order", "delivery_challan", "invoice", "inspection_report", "warranty", "photo", "other"] as const;

export const documentLinkInput = z.object({
  entity_type: z.enum(DOC_ENTITIES), entity_id: uuid, doc_kind: z.enum(DOC_KINDS).default("other"),
  label: z.string().trim().min(1).max(160), document_ref: z.string().trim().min(3).max(500),
}).strict();

export const auditQuery = z.object({ scope: z.enum(["all", "inventory", "procurement", "assets"]).default("all"), resource_id: z.string().trim().max(80).optional() }).merge(page);

/** Read models and the document-reference links for the inventory and procurement screens. Writes here only link references; money and stock stay in their own modules. */
export function createInventoryProcurementService(db: Rpc) {
  return {
    summary: (c: Ctx) => call<Any>(db, "proc_summary_v1", { p_tenant_id: c.tenantId }),
    grns: (c: Ctx, raw: unknown) => {
      const q = page.extend({ po_id: uuid.optional() }).parse(raw ?? {});
      return call<Any>(db, "proc_grns_list_v1", { p_tenant_id: c.tenantId, p_po_id: q.po_id ?? null, p_limit: q.limit, p_offset: q.offset });
    },
    auditTrail: (c: Ctx, raw: unknown) => {
      const q = auditQuery.parse(raw ?? {});
      return call<Any>(db, "proc_audit_trail_v1", { p_tenant_id: c.tenantId, p_actor: c.userId, p_scope: q.scope, p_resource_id: q.resource_id ?? null, p_limit: q.limit, p_offset: q.offset });
    },
    capitalizableLines: (c: Ctx) => call<Any>(db, "asset_capitalizable_lines_v1", { p_tenant_id: c.tenantId, p_limit: 100 }),
    documents: {
      list: (c: Ctx, raw: unknown) => {
        const q = z.object({ entity_type: z.enum(DOC_ENTITIES), entity_id: uuid }).parse(raw);
        return call<Any>(db, "proc_document_links_list_v1", { p_tenant_id: c.tenantId, p_entity_type: q.entity_type, p_entity_id: q.entity_id });
      },
      add: (c: Ctx, raw: unknown) => call<Any>(db, "proc_document_link_add_v1", { p_tenant_id: c.tenantId, p_actor: c.userId, p_data: documentLinkInput.parse(raw) }),
      remove: (c: Ctx, linkId: string) => call<Any>(db, "proc_document_link_remove_v1", { p_tenant_id: c.tenantId, p_actor: c.userId, p_link_id: uuid.parse(linkId) }),
    },
  };
}
export type InventoryProcurementService = ReturnType<typeof createInventoryProcurementService>;
