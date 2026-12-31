import { z } from "zod";
import { DOC_REF_RE } from "@/lib/modules/documents/schemas";

const uuid = z.string().uuid();
const dateYmd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date");
const page = { limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).max(100_000).default(0) };
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const bool = z.union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")]);

export const LOAN_STATUS_FILTERS = ["issued", "returned", "lost", "damaged"] as const;
export const RESERVATION_STATUS_FILTERS = ["queued", "ready_for_pickup", "fulfilled", "cancelled", "expired"] as const;
export const FINE_STATUS_FILTERS = ["pending", "paid", "waived"] as const;
export const REPORT_KINDS = ["circulation", "overdue", "fines", "popular", "collection", "campus"] as const;
export const DOC_ENTITIES = ["book", "license", "acquisition", "loan", "dispute"] as const;
export const DOC_KINDS = ["licence_agreement", "purchase_invoice", "delivery_challan", "damage_evidence", "dispute_evidence", "cover", "other"] as const;
export const ACQUISITION_STATUSES = ["pending", "partially_received", "received", "closed"] as const;

export const dashboardQuery = z.object({ campus_id: uuid.optional() });
export const loansQuery = z.object({ status: z.enum(LOAN_STATUS_FILTERS).optional(), overdue: bool.optional(), q: text(1, 80).optional(), campus_id: uuid.optional(), book_id: uuid.optional(), ...page });
export const reservationsQuery = z.object({ status: z.enum(RESERVATION_STATUS_FILTERS).optional(), book_id: uuid.optional(), campus_id: uuid.optional(), ...page });
export const membersQuery = z.object({ type: z.enum(["student", "staff"]).default("student"), q: text(1, 80).optional(), campus_id: uuid.optional(), ...page });
export const finesQuery = z.object({ status: z.enum(FINE_STATUS_FILTERS).default("pending"), campus_id: uuid.optional(), ...page });
export const digitalQuery = z.object({ campus_id: uuid.optional() });
export const reportQuery = z.object({ kind: z.enum(REPORT_KINDS), from: dateYmd.optional(), to: dateYmd.optional(), campus_id: uuid.optional() });
export const auditQuery = z.object({ action: text(1, 40).optional(), from: dateYmd.optional(), to: dateYmd.optional(), ...page });
export const lookupQuery = z.object({ code: text(1, 60) });
export const acquisitionsQuery = z.object({ status: z.enum(ACQUISITION_STATUSES).optional(), ...page });

/** Raise a purchase indent for books (Module 17 creates and approves it); campus is chosen by the person when they work at several campuses. */
export const acquisitionProposeSchema = z.object({
  campus_id: uuid.nullable().optional(), financial_year_id: uuid.optional(), purpose: text(3, 500), budget_line_id: uuid.nullable().optional(),
  items: z.array(z.object({ book_id: uuid, copies: z.number().int().min(1).max(10_000), unit_price_paise: z.number().int().min(0).max(100_000_000) }).strict()).min(1).max(100),
}).strict().refine((v) => new Set(v.items.map((i) => i.book_id)).size === v.items.length, { message: "each book can appear once", path: ["items"] });
export const acquisitionReceiveInput = z.object({
  goods_receipt_line_id: uuid, copies: z.number().int().min(1).max(10_000), accession_numbers: z.array(text(1, 60)).max(10_000).optional(), idempotency_key: text(3, 120).optional(),
}).strict().refine((v) => !v.accession_numbers || v.accession_numbers.length === v.copies, { message: "accession_numbers must match copies", path: ["accession_numbers"] });
export const acquisitionCloseSchema = z.object({ reason: text(5, 300) }).strict();

export const bookCampusSchema = z.object({ campus_id: uuid }).strict();

export const documentLinkInput = z.object({
  entity_type: z.enum(DOC_ENTITIES), entity_id: uuid, doc_kind: z.enum(DOC_KINDS).default("other"), label: text(1, 160),
  /** A Module 25 reference, `m25:doc:<id>`. Storage keys and URLs are not accepted: Module 25 owns the file and who may open it. */
  document_ref: z.string().trim().regex(DOC_REF_RE, "use a Module 25 document reference (m25:doc:<id>)"),
}).strict();
export const documentListQuery = z.object({ entity_type: z.enum(DOC_ENTITIES), entity_id: uuid });

export type LoansQuery = z.infer<typeof loansQuery>;
