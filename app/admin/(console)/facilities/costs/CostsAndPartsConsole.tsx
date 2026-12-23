"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, IndianRupee, Package, RefreshCw, RotateCcw, Send, Users, X } from "lucide-react";
import {
  FACILITY_CATEGORIES,
  facilitiesApi,
  formatPaiseInr,
  generateIdempotencyKey,
  isUuid,
  rupeesToPaise,
  type BudgetReportRow,
  type FacilityCategory,
  type FacilityCost,
  type FacilityVendor,
  type SparePartRequest,
  type WorkOrder,
} from "../_lib/api";
import {
  FacBadge,
  FacBanner,
  FacEmptyState,
  FacErrorNotice,
  statusTone,
} from "../_components/FacilitiesUI";

type CostsTab = "parts" | "costs" | "budgets" | "vendors";

export default function CostsAndPartsConsole() {
  const [tab, setTab] = useState<CostsTab>("parts");
  const [parts, setParts] = useState<SparePartRequest[]>([]);
  const [costs, setCosts] = useState<FacilityCost[]>([]);
  const [budgetYear, setBudgetYear] = useState("2026-27");
  const [budgets, setBudgets] = useState<BudgetReportRow[]>([]);
  const [vendors, setVendors] = useState<FacilityVendor[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Request spare part form
  const [partWoId, setPartWoId] = useState("");
  const [partItemId, setPartItemId] = useState("");
  const [partLocId, setPartLocId] = useState("");
  const [partQty, setPartQty] = useState("1");
  const [partNote, setPartNote] = useState("");
  const [returnPartId, setReturnPartId] = useState("");
  const [returnQty, setReturnQty] = useState("1");

  // Record cost form
  const [costWoId, setCostWoId] = useState("");
  const [costKind, setCostKind] = useState<"labour" | "vendor" | "other">("labour");
  const [costAmountRs, setCostAmountRs] = useState("");
  const [costVendorId, setCostVendorId] = useState("");
  const [costInvoiceRef, setCostInvoiceRef] = useState("");
  const [costDesc, setCostDesc] = useState("");

  // Post cost to M12 form
  const [postCostId, setPostCostId] = useState("");
  const [expenseAccountId, setExpenseAccountId] = useState("");
  const [payableAccountId, setPayableAccountId] = useState("");

  // Save budget form
  const [budCat, setBudCat] = useState<FacilityCategory>("electrical");
  const [budAmountRs, setBudAmountRs] = useState("");

  // Contractor login form
  const [loginVendorId, setLoginVendorId] = useState("");
  const [loginUserId, setLoginUserId] = useState("");
  const [loginAction, setLoginAction] = useState<"grant" | "revoke">("grant");

  const loadTab = useCallback(
    async (target: CostsTab, year = budgetYear) => {
      setLoading(true);
      setError(null);
      try {
        if (target === "parts") {
          const res = await facilitiesApi.parts.list({ limit: 100 });
          setParts(res.items ?? []);
        } else if (target === "costs") {
          const res = await facilitiesApi.costs.list({ limit: 100 });
          setCosts(res.items ?? []);
        } else if (target === "budgets") {
          const res = await facilitiesApi.budgets.report({ year_label: year });
          setBudgets(res.items ?? []);
        } else {
          const res = await facilitiesApi.vendors.list();
          setVendors(res.items ?? []);
        }
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
      }
    },
    [budgetYear],
  );

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const [partRes, costRes, budRes, vendRes, woRes] = await Promise.all([
          facilitiesApi.parts.list({ limit: 100 }).catch(() => ({ items: [] as SparePartRequest[] })),
          facilitiesApi.costs.list({ limit: 100 }).catch(() => ({ items: [] as FacilityCost[] })),
          facilitiesApi.budgets.report({ year_label: "2026-27" }).catch(() => ({ items: [] as BudgetReportRow[] })),
          facilitiesApi.vendors.list().catch(() => ({ items: [] as FacilityVendor[] })),
          facilitiesApi.workOrders.list({ open_only: "true", limit: 100 }).catch(() => ({ items: [] as WorkOrder[] })),
        ]);
        if (!active) return;
        setParts(partRes.items ?? []);
        setCosts(costRes.items ?? []);
        setBudgets(budRes.items ?? []);
        setVendors(vendRes.items ?? []);
        setWorkOrders(woRes.items ?? []);
      } catch (err) {
        if (active) setError(err);
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, []);

  const handleRequestPart = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.parts.request({
        idempotency_key: generateIdempotencyKey("part"),
        wo_id: partWoId.trim(),
        item_id: partItemId.trim(),
        location_id: partLocId.trim(),
        quantity: Number(partQty) || 1,
        ...(partNote.trim() ? { note: partNote.trim() } : {}),
      });
      setNotice("Spare part request submitted.");
      setPartItemId("");
      setPartLocId("");
      setPartQty("1");
      setPartNote("");
      await loadTab("parts");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePartDecision = async (id: string, decision: "approve" | "reject") => {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.parts.decide(id, { decision });
      setNotice(`Part request ${decision === "approve" ? "approved" : "rejected"}.`);
      await loadTab("parts");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleIssuePart = async (id: string) => {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.parts.issue(id);
      setNotice("Spare parts issued from M17 inventory.");
      await loadTab("parts");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReturnPart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUuid(returnPartId)) {
      setError(new Error("Select or enter a valid Part Request UUID to return unused stock."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.parts.returnPart(returnPartId.trim(), {
        quantity: Number(returnQty) || 1,
        idempotency_key: generateIdempotencyKey("pret"),
      });
      setNotice("Unused spare parts returned to M17 stock.");
      setReturnPartId("");
      setReturnQty("1");
      await loadTab("parts");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddCost = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        idempotency_key: generateIdempotencyKey("cost"),
        wo_id: costWoId.trim(),
        kind: costKind,
        amount_paise: rupeesToPaise(costAmountRs),
      };
      if (costVendorId.trim() && isUuid(costVendorId)) body.vendor_id = costVendorId.trim();
      if (costInvoiceRef.trim()) body.invoice_ref = costInvoiceRef.trim();
      if (costDesc.trim()) body.description = costDesc.trim();

      await facilitiesApi.costs.add(body);
      setNotice("Maintenance cost recorded.");
      setCostAmountRs("");
      setCostInvoiceRef("");
      setCostDesc("");
      await loadTab("costs");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCostDecision = async (id: string, decision: "approve" | "reject") => {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.costs.decide(id, { decision });
      setNotice(`Maintenance cost ${decision === "approve" ? "approved" : "rejected"}.`);
      await loadTab("costs");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostCost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUuid(postCostId) || !isUuid(expenseAccountId) || !isUuid(payableAccountId)) {
      setError(new Error("Enter valid UUIDs for Cost, M12 Expense Account, and M12 Payable Account."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.costs.post(postCostId.trim(), {
        expense_account_id: expenseAccountId.trim(),
        payable_account_id: payableAccountId.trim(),
      });
      setNotice("Approved maintenance cost posted to M12 Finance ledger.");
      setPostCostId("");
      await loadTab("costs");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.budgets.save({
        year_label: budgetYear.trim(),
        category: budCat,
        amount_paise: rupeesToPaise(budAmountRs),
      });
      setNotice(`Budget saved for ${budCat} (${budgetYear.trim()}).`);
      setBudAmountRs("");
      await loadTab("budgets", budgetYear.trim());
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVendorLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUuid(loginVendorId) || !isUuid(loginUserId)) {
      setError(new Error("Select a vendor and enter a valid User UUID."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.vendors.saveLogin({
        vendor_id: loginVendorId.trim(),
        user_id: loginUserId.trim(),
        action: loginAction,
      });
      setNotice(`Contractor login ${loginAction === "grant" ? "granted" : "revoked"}.`);
      setLoginUserId("");
      await loadTab("vendors");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <section className="fac-hero">
        <div className="fac-hero-top">
          <div>
            <span className="fac-eyebrow">
              <IndianRupee size={13} aria-hidden />
              M17 Inventory &amp; M12 Finance Integration
            </span>
            <h1 className="fac-hero-title fac-display">Spare Parts, Vendors, Costs &amp; Budgets</h1>
            <p className="fac-hero-subtitle">
              Requisition and return M17 spare parts, govern labour and contractor invoices with separation of duties,
              post approved costs to the M12 ledger, and monitor annual category budgets.
            </p>
          </div>
        </div>
      </section>

      <div className="fac-tabs" role="tablist" aria-label="Parts, costs and vendors tabs">
        <button type="button" className="fac-tab" data-active={tab === "parts"} onClick={() => setTab("parts")}>
          <Package size={15} aria-hidden />
          Spare Parts ({parts.length})
        </button>
        <button type="button" className="fac-tab" data-active={tab === "costs"} onClick={() => setTab("costs")}>
          <IndianRupee size={15} aria-hidden />
          Maintenance Costs ({costs.length})
        </button>
        <button type="button" className="fac-tab" data-active={tab === "budgets"} onClick={() => setTab("budgets")}>
          Budgets vs. Actuals
        </button>
        <button type="button" className="fac-tab" data-active={tab === "vendors"} onClick={() => setTab("vendors")}>
          <Users size={15} aria-hidden />
          Vendors &amp; Logins ({vendors.length})
        </button>
      </div>

      {notice ? <FacBanner tone="success">{notice}</FacBanner> : null}
      <FacErrorNotice error={error} onRetry={() => void loadTab(tab)} />

      {tab === "parts" ? (
        <div className="fac-grid-2">
          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Spare Part Requisitions</h2>
                <p className="fac-card-desc">Approve requisitions and issue stock directly from M17 stores.</p>
              </div>
              <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => void loadTab("parts")}>
                <RefreshCw size={14} aria-hidden />
              </button>
            </div>
            {loading ? (
              <div className="fac-skeleton" style={{ height: 160 }} />
            ) : parts.length === 0 ? (
              <FacEmptyState title="No spare part requests" description="Requisition M17 parts against any open work order." />
            ) : (
              <div className="fac-table-wrap">
                <table className="fac-table">
                  <thead>
                    <tr>
                      <th>WO / Item</th>
                      <th>Qty</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parts.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: "var(--fac-navy)" }}>{p.item || p.item_id}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--fac-muted)" }}>{p.wo_no || p.wo_id}</div>
                        </td>
                        <td className="fac-tabular">
                          Req {p.qty_requested} · Iss {p.qty_issued} · Ret {p.qty_returned}
                        </td>
                        <td>
                          <FacBadge tone={statusTone(p.status)}>{p.status}</FacBadge>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                            {p.status === "requested" ? (
                              <>
                                <button type="button" className="fac-btn fac-btn-primary fac-btn-sm" disabled={submitting} onClick={() => void handlePartDecision(p.id, "approve")}>
                                  <Check size={13} aria-hidden />
                                </button>
                                <button type="button" className="fac-btn fac-btn-danger fac-btn-sm" disabled={submitting} onClick={() => void handlePartDecision(p.id, "reject")}>
                                  <X size={13} aria-hidden />
                                </button>
                              </>
                            ) : null}
                            {p.status === "approved" ? (
                              <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" disabled={submitting} onClick={() => void handleIssuePart(p.id)}>
                                Issue M17
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
            <section className="fac-card">
              <div className="fac-card-header">
                <div>
                  <h2 className="fac-card-title fac-display">Request Spare Parts</h2>
                </div>
              </div>
              <form onSubmit={(e) => void handleRequestPart(e)} className="fac-form-grid">
                <div className="fac-field fac-field-full">
                  <label className="fac-label" htmlFor="part-wo">
                    Work Order *
                  </label>
                  <select id="part-wo" className="fac-select" required value={partWoId} onChange={(e) => setPartWoId(e.target.value)}>
                    <option value="">Select open WO…</option>
                    {workOrders.map((wo) => (
                      <option key={wo.id} value={wo.id}>
                        {wo.wo_no} — {wo.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="part-item">
                    M17 Item UUID *
                  </label>
                  <input id="part-item" className="fac-input" required placeholder="Inventory item UUID" value={partItemId} onChange={(e) => setPartItemId(e.target.value)} />
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="part-store">
                    M17 Store Location UUID *
                  </label>
                  <input id="part-store" className="fac-input" required placeholder="Store location UUID" value={partLocId} onChange={(e) => setPartLocId(e.target.value)} />
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="part-qty">
                    Quantity *
                  </label>
                  <input id="part-qty" type="number" min={1} className="fac-input" required value={partQty} onChange={(e) => setPartQty(e.target.value)} />
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="part-note">
                    Note
                  </label>
                  <input id="part-note" className="fac-input" placeholder="Optional part note" value={partNote} onChange={(e) => setPartNote(e.target.value)} />
                </div>
                <div className="fac-field fac-field-full">
                  <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                    Submit Requisition
                  </button>
                </div>
              </form>
            </section>

            <section className="fac-card">
              <div className="fac-card-header">
                <div>
                  <h2 className="fac-card-title fac-display">
                    <RotateCcw size={15} aria-hidden />
                    Return Unused Parts
                  </h2>
                </div>
              </div>
              <form onSubmit={(e) => void handleReturnPart(e)} style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                <input
                  className="fac-input"
                  style={{ flex: "1 1 200px" }}
                  placeholder="Issued Part Request UUID"
                  value={returnPartId}
                  onChange={(e) => setReturnPartId(e.target.value)}
                />
                <input
                  type="number"
                  min={1}
                  className="fac-input"
                  style={{ width: "90px" }}
                  value={returnQty}
                  onChange={(e) => setReturnQty(e.target.value)}
                />
                <button type="submit" className="fac-btn fac-btn-secondary fac-btn-sm" disabled={submitting}>
                  Return Stock
                </button>
              </form>
            </section>
          </div>
        </div>
      ) : null}

      {tab === "costs" ? (
        <div className="fac-grid-2">
          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Maintenance Costs</h2>
                <p className="fac-card-desc">Separation of duties prevents recorders from approving or posting their own entries.</p>
              </div>
              <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => void loadTab("costs")}>
                <RefreshCw size={14} aria-hidden />
              </button>
            </div>
            {loading ? (
              <div className="fac-skeleton" style={{ height: 160 }} />
            ) : costs.length === 0 ? (
              <FacEmptyState title="No maintenance costs logged" description="Record labour, vendor, or miscellaneous costs against a work order." />
            ) : (
              <div className="fac-table-wrap">
                <table className="fac-table">
                  <thead>
                    <tr>
                      <th>WO / Kind</th>
                      <th>Amount</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {costs.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: "var(--fac-navy)" }}>{c.wo_no || c.wo_id}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--fac-muted)" }}>
                            {c.kind} {c.invoice_ref ? `· Inv ${c.invoice_ref}` : ""}
                          </div>
                        </td>
                        <td className="fac-tabular">
                          <div style={{ fontWeight: 700 }}>{formatPaiseInr(c.amount_paise)}</div>
                          {c.over_budget ? <FacBadge tone="coral">Over budget</FacBadge> : null}
                        </td>
                        <td>
                          <FacBadge tone={statusTone(c.status)}>{c.status}</FacBadge>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                            {c.status === "recorded" ? (
                              <>
                                <button type="button" className="fac-btn fac-btn-primary fac-btn-sm" disabled={submitting} onClick={() => void handleCostDecision(c.id, "approve")}>
                                  Approve
                                </button>
                                <button type="button" className="fac-btn fac-btn-danger fac-btn-sm" disabled={submitting} onClick={() => void handleCostDecision(c.id, "reject")}>
                                  Reject
                                </button>
                              </>
                            ) : null}
                            {c.status === "approved" ? (
                              <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => setPostCostId(c.id)}>
                                Select for M12
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
            <section className="fac-card">
              <div className="fac-card-header">
                <div>
                  <h2 className="fac-card-title fac-display">Record Maintenance Cost</h2>
                </div>
              </div>
              <form onSubmit={(e) => void handleAddCost(e)} className="fac-form-grid">
                <div className="fac-field fac-field-full">
                  <label className="fac-label" htmlFor="cost-wo">
                    Work Order *
                  </label>
                  <select id="cost-wo" className="fac-select" required value={costWoId} onChange={(e) => setCostWoId(e.target.value)}>
                    <option value="">Select work order…</option>
                    {workOrders.map((wo) => (
                      <option key={wo.id} value={wo.id}>
                        {wo.wo_no} — {wo.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="cost-kind">
                    Cost Type
                  </label>
                  <select id="cost-kind" className="fac-select" value={costKind} onChange={(e) => setCostKind(e.target.value as "labour" | "vendor" | "other")}>
                    <option value="labour">Labour</option>
                    <option value="vendor">Vendor Invoice</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="cost-amt">
                    Amount (₹) *
                  </label>
                  <input id="cost-amt" type="number" min={0.01} step="0.01" className="fac-input" required value={costAmountRs} onChange={(e) => setCostAmountRs(e.target.value)} />
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="cost-vendor">
                    Vendor (optional)
                  </label>
                  <select id="cost-vendor" className="fac-select" value={costVendorId} onChange={(e) => setCostVendorId(e.target.value)}>
                    <option value="">None</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="cost-inv">
                    Invoice Ref
                  </label>
                  <input id="cost-inv" className="fac-input" placeholder="INV-2026-088" value={costInvoiceRef} onChange={(e) => setCostInvoiceRef(e.target.value)} />
                </div>
                <div className="fac-field fac-field-full">
                  <label className="fac-label" htmlFor="cost-desc">
                    Description
                  </label>
                  <input id="cost-desc" className="fac-input" placeholder="Technician overtime / contractor callout" value={costDesc} onChange={(e) => setCostDesc(e.target.value)} />
                </div>
                <div className="fac-field fac-field-full">
                  <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                    Record Cost
                  </button>
                </div>
              </form>
            </section>

            <section className="fac-card">
              <div className="fac-card-header">
                <div>
                  <h2 className="fac-card-title fac-display">
                    <Send size={15} aria-hidden />
                    Post Approved Cost to M12 Ledger
                  </h2>
                </div>
              </div>
              <form onSubmit={(e) => void handlePostCost(e)} className="fac-form-grid">
                <div className="fac-field fac-field-full">
                  <label className="fac-label" htmlFor="post-cost-id">
                    Approved Cost UUID *
                  </label>
                  <input id="post-cost-id" className="fac-input" required value={postCostId} onChange={(e) => setPostCostId(e.target.value)} />
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="post-exp">
                    M12 Expense Account UUID *
                  </label>
                  <input id="post-exp" className="fac-input" required value={expenseAccountId} onChange={(e) => setExpenseAccountId(e.target.value)} />
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="post-pay">
                    M12 Payable Account UUID *
                  </label>
                  <input id="post-pay" className="fac-input" required value={payableAccountId} onChange={(e) => setPayableAccountId(e.target.value)} />
                </div>
                <div className="fac-field fac-field-full">
                  <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                    Post to M12 Finance
                  </button>
                </div>
              </form>
            </section>
          </div>
        </div>
      ) : null}

      {tab === "budgets" ? (
        <div className="fac-grid-2">
          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Maintenance Budget vs. Actuals</h2>
                <p className="fac-card-desc">Financial year comparison (format YYYY-YY, e.g. 2026-27).</p>
              </div>
              <div style={{ display: "flex", gap: "0.45rem" }}>
                <input
                  className="fac-input"
                  style={{ width: "110px" }}
                  value={budgetYear}
                  onChange={(e) => setBudgetYear(e.target.value)}
                  aria-label="Financial year"
                />
                <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => void loadTab("budgets", budgetYear)}>
                  Load FY
                </button>
              </div>
            </div>
            {budgets.length === 0 ? (
              <FacEmptyState title="No budget lines for this year" description="Allocate a category budget for this financial year." />
            ) : (
              <div className="fac-table-wrap">
                <table className="fac-table">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Budget</th>
                      <th>Approved</th>
                      <th>Posted</th>
                      <th>Remaining</th>
                    </tr>
                  </thead>
                  <tbody>
                    {budgets.map((b) => (
                      <tr key={b.category}>
                        <td style={{ fontWeight: 700, color: "var(--fac-navy)" }}>{b.category.replace(/_/g, " ")}</td>
                        <td className="fac-tabular">{formatPaiseInr(b.budget_paise)}</td>
                        <td className="fac-tabular">{formatPaiseInr(b.approved_paise)}</td>
                        <td className="fac-tabular">{formatPaiseInr(b.posted_paise)}</td>
                        <td className="fac-tabular" style={{ fontWeight: 700, color: b.remaining_paise < 0 ? "var(--fac-coral)" : "var(--fac-teal)" }}>
                          {formatPaiseInr(b.remaining_paise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Set Category Budget</h2>
              </div>
            </div>
            <form onSubmit={(e) => void handleSaveBudget(e)} className="fac-form-grid">
              <div className="fac-field">
                <label className="fac-label" htmlFor="bud-fy">
                  Financial Year *
                </label>
                <input id="bud-fy" className="fac-input" required pattern="\d{4}-\d{2}" value={budgetYear} onChange={(e) => setBudgetYear(e.target.value)} />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="bud-cat">
                  Category
                </label>
                <select id="bud-cat" className="fac-select" value={budCat} onChange={(e) => setBudCat(e.target.value as FacilityCategory)}>
                  {FACILITY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fac-field fac-field-full">
                <label className="fac-label" htmlFor="bud-amt">
                  Annual Allocation (₹) *
                </label>
                <input id="bud-amt" type="number" min={0} step="0.01" className="fac-input" required value={budAmountRs} onChange={(e) => setBudAmountRs(e.target.value)} />
              </div>
              <div className="fac-field fac-field-full">
                <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                  Save Budget Allocation
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {tab === "vendors" ? (
        <div className="fac-grid-2">
          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Approved M17 Vendors</h2>
                <p className="fac-card-desc">External maintenance contractors eligible for work orders and portal logins.</p>
              </div>
            </div>
            {vendors.length === 0 ? (
              <FacEmptyState title="No approved M17 vendors" description="Approve maintenance vendors in M17 Procurement to assign them here." />
            ) : (
              <div className="fac-table-wrap">
                <table className="fac-table">
                  <thead>
                    <tr>
                      <th>Vendor</th>
                      <th>Contact</th>
                      <th>Active Logins</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vendors.map((v) => (
                      <tr key={v.id}>
                        <td style={{ fontWeight: 700, color: "var(--fac-navy)" }}>{v.name}</td>
                        <td>{v.contact_name || v.email || v.phone || "—"}</td>
                        <td className="fac-tabular">{v.active_logins ?? 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Contractor Portal Access</h2>
                <p className="fac-card-desc">Grant or revoke scoped contractor login access (sees only assigned approved WOs).</p>
              </div>
            </div>
            <form onSubmit={(e) => void handleVendorLogin(e)} className="fac-form-grid">
              <div className="fac-field fac-field-full">
                <label className="fac-label" htmlFor="vend-sel">
                  Approved Vendor *
                </label>
                <select id="vend-sel" className="fac-select" required value={loginVendorId} onChange={(e) => setLoginVendorId(e.target.value)}>
                  <option value="">Select vendor…</option>
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="vend-user">
                  Contractor User UUID *
                </label>
                <input id="vend-user" className="fac-input" required placeholder="User UUID" value={loginUserId} onChange={(e) => setLoginUserId(e.target.value)} />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="vend-act">
                  Action
                </label>
                <select id="vend-act" className="fac-select" value={loginAction} onChange={(e) => setLoginAction(e.target.value as "grant" | "revoke")}>
                  <option value="grant">Grant access</option>
                  <option value="revoke">Revoke access</option>
                </select>
              </div>
              <div className="fac-field fac-field-full">
                <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                  Apply Contractor Access
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </>
  );
}
