/** Row shapes the screens read. Quantities arrive as JSON numbers and money as integer paise. */
export type Id = string;

export interface Caps {
  /** Who is signed in; used only to explain why an approve button is off (the database enforces maker-checker). */
  userId: string;
  role: string;
  invRead: boolean; invWrite: boolean; invApprove: boolean;
  indent: boolean; poApprove: boolean; poCreate: boolean; grn: boolean; invoiceMatch: boolean; payRelease: boolean;
  /** Audit trail is for office roles. */
  office: boolean;
}

export interface Item { id: Id; item_code: string; name: string; category: string; unit: string; current_qty: number; reorder_level: number; unit_cost_paise: number; storage_location: string | null; is_active: boolean }
export interface LowStockItem extends Item { deficit_qty: number; severity: string }
export interface Location { id: Id; code: string; name: string; is_default: boolean; is_active: boolean; campus_id?: Id | null }
export interface StockLevel { item_id: Id; item_code: string; item_name: string; location_id: Id; location_code: string; qty: number }
export interface Movement { id: Id; item_id: Id; txn_type: string; quantity: number; qty_before: number; qty_after: number; department_name: string | null; reference_no: string | null; notes: string | null; recorded_by: Id; approved_by: Id | null; created_at: string }
export interface Transfer { id: Id; item_id: Id; from_location_id: Id; to_location_id: Id; quantity: number; reference_no: string | null; notes: string | null; transferred_by: Id; created_at: string }
export interface Adjustment { id: Id; item_id: Id; location_id: Id | null; txn_type: string; quantity: number; reason: string; status: string; requested_by: Id; decided_by: Id | null; decision_note: string | null; created_at: string }
export interface StockAudit { id: Id; item_id: Id; system_qty: number; physical_qty: number; variance_qty: number; reason: string | null; status: string; counted_by: Id; approved_by: Id | null; created_at: string }
export interface Reconciliation { ok: boolean; item_mismatches: Array<{ item_id: Id; item_code: string; item_total: number; sum_of_locations: number }>; location_mismatches: Array<{ item_id: Id; location_id: Id; recorded_qty: number; expected_qty: number }> }

export interface Vendor { id: Id; vendor_code: string; name: string; gstin: string | null; pan_number: string | null; contact_name: string | null; contact_phone: string | null; contact_email: string | null; payment_terms_days: number; is_approved: boolean; status: string }
export interface IndentLine { id: Id; line_no: number; item_name: string; item_code: string | null; quantity: number; unit: string; estimated_unit_price_paise: number; inventory_item_id?: Id | null }
export interface Indent { campus_id?: Id | null; id: Id; indent_no: string; department_name: string; purpose: string; status: string; estimated_total_paise: number; budget_check_status: string; requested_by: Id; approved_by: Id | null; approval_note: string | null; created_at: string; lines: IndentLine[] }
export interface Comparison { indent_id: Id; distinct_vendors: number; minimum_required: number; meets_minimum: boolean; quotations: Array<{
  quotation_id: Id; vendor_id: Id; vendor_name: string; quoted_total_paise: number; delivery_days: number | null; price_rank: number; is_lowest: boolean; is_selected: boolean; selection_justification: string | null;
  evaluations: number; avg_price_score: number | null; avg_quality_score: number | null; avg_delivery_score: number | null }> }
export interface Exception { id: Id; indent_id: Id | null; vendor_id: Id | null; reason: string; status: string; requested_by: Id; decided_by: Id | null; decision_note: string | null; used_by_po_id: Id | null; created_at: string }
export interface PoLine { id: Id; line_no: number; item_name: string; item_code: string | null; ordered_qty: number; received_qty: number; accepted_qty: number; unit: string; unit_price_paise: number; tax_rate_bps: number; line_total_paise: number; inventory_item_id: Id | null }
export interface PurchaseOrder { campus_id?: Id | null; id: Id; po_no: string; status: string; vendor_id: Id; vendor_name: string; indent_id: Id | null; subtotal_paise: number; tax_paise: number; total_paise: number; expected_delivery_on: string | null; created_by: Id; created_at: string; lines: PoLine[] }
export interface GrnLine { id: Id; po_line_id: Id; line_no: number; item_name: string; item_code: string | null; unit: string; received_qty: number; accepted_qty: number; rejected_qty: number; rejection_reason: string | null; stock_status: string; stock_reason: string | null; inventory_item_id: Id | null; capitalized_units: number }
export interface Grn { id: Id; grn_no: string; po_id: Id; po_no: string; vendor_name: string; received_on: string; delivery_challan_no: string | null; inspection_status: string; notes: string | null; created_at: string; lines: GrnLine[] }
export interface Invoice { id: Id; vendor_id: Id; vendor_name: string; po_id: Id | null; invoice_no: string; invoice_date: string; due_date: string; subtotal_paise: number; tax_paise: number; total_paise: number; match_status: string; payment_status: string; payable_journal_id: Id | null; payment_journal_id: Id | null }
export interface MatchResult { passed: boolean; qty_discrepancies: Array<Record<string, unknown>>; price_discrepancies: Array<Record<string, unknown>>; total_variance_paise: number }
export interface BankAccount { id: Id; bank_name: string; account_label: string; account_number_last4: string | null; coa_account_id: Id }
export interface Summary { indents_pending: number; pos_pending: number; pos_open: number; pos_open_value_paise: number; invoices_unmatched: number; invoices_unpaid: number; exceptions_pending: number; adjustments_pending: number; audits_pending: number; grn_lines_to_capitalize: number }
export interface AuditEntry { id: Id; action: string; resource_type: string; resource_id: string | null; actor_user_id: Id | null; actor_role: string | null; metadata: Record<string, unknown>; created_at: string }
/** A document linked to a record. `document_ref` is a Module 25 reference (`m25:doc:<id>`) and is only present for those; older rows never carry their stored key. */
export interface DocLink {
  id: Id; entity_type: string; entity_id: Id; doc_kind: string; label: string; created_at: string;
  ref_kind: "m25" | "legacy"; document_ref?: string; available: boolean; reason?: string; can_download?: boolean; certificate_revoked?: boolean;
  document: { id: Id; title: string; category: string; status: string; ref: string; expires_on: string | null; current: { version_no: number; mime_type: string; size_bytes: number; original_filename: string } | null } | null;
}
export interface CampusChoices { mode: string; items: { id: Id; code: string; name: string; status: string; is_primary: boolean }[]; default_campus_id: Id | null }
export interface Asset { campus_id?: Id | null; id: Id; asset_tag: string; name: string; category: string; status: string; condition: string; location_label: string; purchase_date: string | null; purchase_cost_paise: number; depreciation_rate_bps: number; serial_no: string | null; brand_model: string | null; vendor_id: Id | null; purchase_order_id: Id | null; goods_receipt_line_id: Id | null; vendor_invoice_id: Id | null; custodian_staff_id: Id | null; disposal_reason?: string | null; disposal_requested_by?: Id | null }
export interface CapitalizableLine { goods_receipt_line_id: Id; grn_no: string; received_on: string; po_id: Id; po_no: string; vendor_name: string; line_no: number; item_name: string; item_code: string | null; accepted_units: number; capitalized_units: number; unit_price_paise: number; matched_invoice_id: Id | null }
