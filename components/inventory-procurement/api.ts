import { portalFetchJson } from "@/lib/portal/api";
import type {
  Adjustment, Asset, CampusChoices, AuditEntry, BankAccount, CapitalizableLine, Comparison, DocLink, Exception, Grn, Indent, Invoice, Item, Location, LowStockItem, MatchResult, Movement,
  PurchaseOrder, Reconciliation, StockAudit, StockLevel, Summary, Transfer, Vendor,
} from "./types";

const INV = "/api/v1/inventory";
const PRC = "/api/v1/finance/procurement";
const AST = "/api/v1/assets";

const qs = (o: Record<string, string | number | boolean | null | undefined>): string => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};
type Body = Record<string, unknown>;
type Opt = { signal?: AbortSignal };
const get = <T>(path: string, o?: Opt) => portalFetchJson<T>(path, { signal: o?.signal });
const send = <T>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: Body) => portalFetchJson<T>(path, { method, body });

/** Every call the screens make. `tests/inventory-procurement-ui.test.ts` checks each path against the route files, so a rename cannot leave a dead button. */
export const api = {
  inventory: {
    campuses: (o?: Opt) => get<CampusChoices>(`${INV}/campuses`, o),
    items: (f: { category?: string; is_active?: boolean } = {}, o?: Opt) => get<{ items: Item[] }>(`${INV}/items${qs(f)}`, o),
    createItem: (b: Body) => send<Item>("POST", `${INV}/items`, b),
    updateItem: (id: string, b: Body) => send<Item>("PATCH", `${INV}/items/${id}`, b),
    csvUrl: `${INV}/items?format=csv`,
    lowStock: (o?: Opt) => get<{ items: LowStockItem[]; count: number }>(`${INV}/low-stock`, o),
    locations: (o?: Opt) => get<{ items: Location[] }>(`${INV}/locations`, o),
    saveLocation: (b: Body) => send<Location>("POST", `${INV}/locations`, b),
    stockLevels: (itemId?: string, o?: Opt) => get<{ items: StockLevel[] }>(`${INV}/stock-levels${qs({ item_id: itemId })}`, o),
    movements: (f: { item_id?: string; txn_type?: string } = {}, o?: Opt) => get<{ items: Movement[] }>(`${INV}/transactions${qs(f)}`, o),
    recordMovement: (b: Body) => send<Body>("POST", `${INV}/transactions`, b),
    transfers: (itemId?: string, o?: Opt) => get<{ items: Transfer[] }>(`${INV}/transfers${qs({ item_id: itemId })}`, o),
    transfer: (b: Body) => send<Body>("POST", `${INV}/transfers`, b),
    adjustments: (status?: string, o?: Opt) => get<{ items: Adjustment[] }>(`${INV}/adjustments${qs({ status })}`, o),
    requestAdjustment: (b: Body) => send<Adjustment>("POST", `${INV}/adjustments`, b),
    decideAdjustment: (id: string, b: Body) => send<Adjustment>("POST", `${INV}/adjustments/${id}/decide`, b),
    audits: (status?: string, o?: Opt) => get<{ items: StockAudit[] }>(`${INV}/audits${qs({ status })}`, o),
    createAudit: (b: Body) => send<StockAudit>("POST", `${INV}/audits`, b),
    decideAudit: (id: string, b: Body) => send<Body>("POST", `${INV}/audits/${id}/approve`, b),
    reconcile: (itemId?: string, o?: Opt) => get<Reconciliation>(`${INV}/reconciliation${qs({ item_id: itemId })}`, o),
    auditTrail: (f: { scope?: string; resource_id?: string; limit?: number; offset?: number } = {}, o?: Opt) => get<{ total: number; items: AuditEntry[] }>(`${INV}/audit-trail${qs(f)}`, o),
  },
  procurement: {
    summary: (o?: Opt) => get<Summary>(`${PRC}/summary`, o),
    vendors: (o?: Opt) => get<{ items: Vendor[] }>(`${PRC}/vendors`, o),
    createVendor: (b: Body) => send<Vendor>("POST", `${PRC}/vendors`, b),
    updateVendor: (id: string, b: Body) => send<Vendor>("PATCH", `${PRC}/vendors/${id}`, b),
    scorecard: (id: string, o?: Opt) => get<Record<string, unknown>>(`${PRC}/vendors/${id}`, o),
    indents: (f: { status?: string; limit?: number; offset?: number } = {}, o?: Opt) => get<{ items: Indent[] }>(`${PRC}/indents${qs(f)}`, o),
    createIndent: (b: Body) => send<Indent>("POST", `${PRC}/indents`, b),
    decideIndent: (id: string, b: Body) => send<Indent>("POST", `${PRC}/indents/${id}/approve`, b),
    comparison: (indentId: string, o?: Opt) => get<Comparison>(`${PRC}/indents/${indentId}/comparison`, o),
    addQuotation: (indentId: string, b: Body) => send<Body>("POST", `${PRC}/indents/${indentId}/quotations`, b),
    evaluateQuotation: (id: string, b: Body) => send<Body>("POST", `${PRC}/quotations/${id}/evaluate`, b),
    selectQuotation: (id: string, b: Body) => send<Body>("POST", `${PRC}/quotations/${id}/select`, b),
    settings: (o?: Opt) => get<{ min_quotations: number }>(`${PRC}/settings`, o),
    setMinQuotations: (n: number) => send<Body>("PUT", `${PRC}/settings`, { min_quotations: n }),
    exceptions: (status?: string, o?: Opt) => get<{ items: Exception[] }>(`${PRC}/exceptions${qs({ status })}`, o),
    requestException: (b: Body) => send<Exception>("POST", `${PRC}/exceptions`, b),
    decideException: (id: string, b: Body) => send<Exception>("POST", `${PRC}/exceptions/${id}/decide`, b),
    orders: (f: { status?: string; limit?: number; offset?: number } = {}, o?: Opt) => get<{ items: PurchaseOrder[] }>(`${PRC}/purchase-orders${qs(f)}`, o),
    createOrder: (b: Body) => send<PurchaseOrder>("POST", `${PRC}/purchase-orders`, b),
    approveOrder: (id: string, b: Body) => send<PurchaseOrder>("POST", `${PRC}/purchase-orders/${id}/approve`, b),
    grns: (f: { po_id?: string; limit?: number; offset?: number } = {}, o?: Opt) => get<{ total: number; items: Grn[] }>(`${PRC}/grns${qs(f)}`, o),
    recordGrn: (b: Body) => send<Body>("POST", `${PRC}/grn`, b),
    invoices: (f: { match_status?: string; payment_status?: string; limit?: number; offset?: number } = {}, o?: Opt) => get<{ items: Invoice[] }>(`${PRC}/invoices${qs(f)}`, o),
    createInvoice: (b: Body) => send<Invoice>("POST", `${PRC}/invoices`, b),
    matchInvoice: (b: Body) => send<{ match: MatchResult } & Body>("POST", `${PRC}/invoice-match`, b),
    releasePayment: (id: string, b: Body) => send<Body>("POST", `${PRC}/invoices/${id}/release-payment`, b),
    banks: (o?: Opt) => get<{ items?: BankAccount[] } | BankAccount[]>("/api/v1/finance/bank-accounts", o),
    docs: (entityType: string, entityId: string, o?: Opt) => get<{ items: DocLink[]; campus_code: string }>(`${PRC}/documents${qs({ entity_type: entityType, entity_id: entityId })}`, o),
    linkDoc: (b: Body) => send<DocLink>("POST", `${PRC}/documents`, b),
    unlinkDoc: (id: string) => send<DocLink>("DELETE", `${PRC}/documents/${id}`),
  },
  assets: {
    list: (f: { status?: string; category?: string } = {}, o?: Opt) => get<{ items: Asset[] }>(`${AST}${qs(f)}`, o),
    get: (id: string, o?: Opt) => get<Asset & { maintenance?: Array<Record<string, unknown>> }>(`${AST}/${id}`, o),
    create: (b: Body) => send<Asset>("POST", AST, b),
    capitalizable: (o?: Opt) => get<{ items: CapitalizableLine[] }>(`${AST}/capitalizable`, o),
    capitalize: (b: Body) => send<{ created: number; already_capitalized: number; accepted_units: number; assets: Array<{ asset_id: string; asset_tag: string }> }>("POST", `${AST}/capitalize`, b),
    transfer: (id: string, b: Body) => send<Body>("POST", `${AST}/${id}/transfer`, b),
    requestDisposal: (id: string, b: Body) => send<Asset>("POST", `${AST}/${id}/request-disposal`, b),
    decideDisposal: (id: string, b: Body) => send<Asset>("POST", `${AST}/${id}/approve-disposal`, b),
    maintenance: (id: string, o?: Opt) => get<{ items: Array<Record<string, unknown>> }>(`${AST}/${id}/maintenance`, o),
    logMaintenance: (id: string, b: Body) => send<Body>("POST", `${AST}/${id}/maintenance`, b),
  },
} as const;

/** The paths above, with an example id, for the contract test. */
export const API_PATHS: ReadonlyArray<{ method: string; path: string }> = [
  ["GET", `${INV}/campuses`], ["GET", `${INV}/items`], ["POST", `${INV}/items`], ["PATCH", `${INV}/items/ID`], ["GET", `${INV}/low-stock`], ["GET", `${INV}/locations`], ["POST", `${INV}/locations`],
  ["GET", `${INV}/stock-levels`], ["GET", `${INV}/transactions`], ["POST", `${INV}/transactions`], ["GET", `${INV}/transfers`], ["POST", `${INV}/transfers`],
  ["GET", `${INV}/adjustments`], ["POST", `${INV}/adjustments`], ["POST", `${INV}/adjustments/ID/decide`], ["GET", `${INV}/audits`], ["POST", `${INV}/audits`], ["POST", `${INV}/audits/ID/approve`],
  ["GET", `${INV}/reconciliation`], ["GET", `${INV}/audit-trail`],
  ["GET", `${PRC}/summary`], ["GET", `${PRC}/vendors`], ["POST", `${PRC}/vendors`], ["PATCH", `${PRC}/vendors/ID`], ["GET", `${PRC}/vendors/ID`],
  ["GET", `${PRC}/indents`], ["POST", `${PRC}/indents`], ["POST", `${PRC}/indents/ID/approve`], ["GET", `${PRC}/indents/ID/comparison`], ["POST", `${PRC}/indents/ID/quotations`],
  ["POST", `${PRC}/quotations/ID/evaluate`], ["POST", `${PRC}/quotations/ID/select`], ["GET", `${PRC}/settings`], ["PUT", `${PRC}/settings`],
  ["GET", `${PRC}/exceptions`], ["POST", `${PRC}/exceptions`], ["POST", `${PRC}/exceptions/ID/decide`],
  ["GET", `${PRC}/purchase-orders`], ["POST", `${PRC}/purchase-orders`], ["POST", `${PRC}/purchase-orders/ID/approve`],
  ["GET", `${PRC}/grns`], ["POST", `${PRC}/grn`], ["GET", `${PRC}/invoices`], ["POST", `${PRC}/invoices`], ["POST", `${PRC}/invoice-match`], ["POST", `${PRC}/invoices/ID/release-payment`],
  ["GET", "/api/v1/finance/budgets"], ["GET", "/api/v1/finance/bank-accounts"], ["GET", `${PRC}/documents`], ["POST", `${PRC}/documents`], ["DELETE", `${PRC}/documents/ID`],
  ["GET", AST], ["GET", `${AST}/ID`], ["POST", AST], ["GET", `${AST}/capitalizable`], ["POST", `${AST}/capitalize`], ["POST", `${AST}/ID/transfer`],
  ["POST", `${AST}/ID/request-disposal`], ["POST", `${AST}/ID/approve-disposal`], ["GET", `${AST}/ID/maintenance`], ["POST", `${AST}/ID/maintenance`],
].map(([method, path]) => ({ method: method!, path: path! }));

/** Approved or draft budget lines a purchase can be charged to. Needs a finance role; others get an empty list and the picker is hidden. */
export interface BudgetLineOption { id: string; label: string }
export async function loadBudgetLines(signal?: AbortSignal): Promise<BudgetLineOption[]> {
  try {
    const res = await portalFetchJson<Array<{ name: string; status: string; lines?: Array<{ id: string; category_label: string; account_code?: string }> }>>("/api/v1/finance/budgets", { signal });
    return (Array.isArray(res) ? res : []).filter((b) => b.status !== "locked").flatMap((b) => (b.lines ?? []).map((l) => ({ id: l.id, label: `${b.name} · ${l.category_label}${l.account_code ? ` (${l.account_code})` : ""}` })));
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    return [];
  }
}
