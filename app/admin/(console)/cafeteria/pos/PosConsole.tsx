"use client";

import { PersonSelect } from "@/components/admin/PersonSelect";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  cafeteriaApi,
  computePosCartTotals,
  formatDateTimeIst,
  formatPaise,
  hasCapability,
  isValidUpiReference,
  makeIdempotencyKey,
  mapCafeteriaError,
  parseRupeesToPaise,
  todayIstDate,
  type CafeteriaCapability,
  type CafeteriaCategory,
  type CafeteriaFacility,
  type CafeteriaItem,
  type CafeteriaOrder,
  type CafeteriaShift,
  type CafeteriaVariant,
  type PaymentMethod,
  type SubjectKind,
} from "../_lib/api";
import {
  AllergenNoticeBanner,
  BoundaryDisclosure,
  CapabilityNotice,
  EmptyState,
  ErrorBanner,
  FacilitySelector,
  LoadingBlock,
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  SuccessBanner,
} from "../_components/CafeteriaUI";

interface CartItem {
  item: CafeteriaItem;
  variant: CafeteriaVariant;
  qty: number;
}

export function PosConsole() {
  const [facilities, setFacilities] = useState<CafeteriaFacility[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [facilityDetail, setFacilityDetail] = useState<CafeteriaFacility | null>(null);
  const [caps, setCaps] = useState<CafeteriaCapability[]>([]);
  const [categories, setCategories] = useState<CafeteriaCategory[]>([]);
  const [items, setItems] = useState<CafeteriaItem[]>([]);
  const [allergenNotice, setAllergenNotice] = useState<string | null>(null);
  const [openShift, setOpenShift] = useState<CafeteriaShift | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Shift open / close
  const [shiftCounterId, setShiftCounterId] = useState("");
  const [openingCashRupees, setOpeningCashRupees] = useState("500.00");
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [countedCashRupees, setCountedCashRupees] = useState("0.00");
  const [closeNote, setCloseNote] = useState("");

  // Catalogue search & filter
  const [searchTerm, setSearchTerm] = useState("");
  const [activeCategoryId, setActiveCategoryId] = useState<string>("");

  // Cart & checkout
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerKind, setCustomerKind] = useState<SubjectKind>("guest");
  const [customerUuid, setCustomerUuid] = useState("");
  const [guestName, setGuestName] = useState("Walk-in Customer");
  const [discountPct, setDiscountPct] = useState("0");
  const [discountReason, setDiscountReason] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [tenderedRupees, setTenderedRupees] = useState("");
  const [upiRef, setUpiRef] = useState("");
  const [draftOrder, setDraftOrder] = useState<CafeteriaOrder | null>(null);

  // Receipt modal
  const [receiptData, setReceiptData] = useState<Record<string, unknown> | null>(null);

  const loadData = useCallback(async (facId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const facRes = await cafeteriaApi.listFacilities();
      const list = facRes.facilities ?? [];
      setFacilities(list);
      const targetId = facId || selectedId || list[0]?.id || "";
      if (targetId && targetId !== selectedId) setSelectedId(targetId);

      const [catRes, itemRes] = await Promise.all([
        cafeteriaApi.listCategories(),
        cafeteriaApi.listItems({ facility_id: targetId || undefined, status: "active" }),
      ]);
      setCategories(catRes.categories ?? []);
      setItems(itemRes.items ?? []);
      if (itemRes.allergen_notice) setAllergenNotice(itemRes.allergen_notice);

      if (targetId) {
        const [fDet, shiftRes] = await Promise.all([
          cafeteriaApi.getFacility(targetId),
          cafeteriaApi.listShifts({ facility_id: targetId, from: todayIstDate(), status: "open" }),
        ]);
        setFacilityDetail(fDet);
        setCaps(fDet.my_capabilities ?? facRes.my_capabilities ?? []);
        const activeOpen = (shiftRes.shifts ?? [])[0] ?? null;
        setOpenShift(activeOpen);
        if (!shiftCounterId && fDet.counters && fDet.counters[0]) {
          setShiftCounterId(fDet.counters[0].id);
        }
      } else {
        setCaps(facRes.my_capabilities ?? []);
      }
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setLoading(false);
    }
  }, [selectedId, shiftCounterId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadData(selectedId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedId, loadData]);

  const canPos = hasCapability(caps, "pos");

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items.filter((item) => {
      if (activeCategoryId && item.category_id !== activeCategoryId) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || item.code.toLowerCase().includes(q);
    });
  }, [items, activeCategoryId, searchTerm]);

  const cartTotals = useMemo(() => {
    const bps = Math.max(0, Math.min(10000, Math.round(Number(discountPct || "0") * 100)));
    return computePosCartTotals(
      cart.map((c) => ({
        variant_id: c.variant.id,
        unit_price_paise: c.variant.price_paise,
        qty: c.qty,
        tax_bps: c.item.tax_bps,
        tax_inclusive: c.item.tax_inclusive,
      })),
      bps > 0 ? { discount_bps: bps } : undefined,
    );
  }, [cart, discountPct]);

  const addToCart = (item: CafeteriaItem, variant: CafeteriaVariant) => {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.variant.id === variant.id);
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, qty: Math.min(100, c.qty + 1) } : c));
      }
      return [...prev, { item, variant, qty: 1 }];
    });
  };

  const updateCartQty = (variantId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.variant.id === variantId ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0),
    );
  };

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !shiftCounterId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const sh = await cafeteriaApi.openShift(selectedId, {
        counter_id: shiftCounterId,
        opening_cash_paise: parseRupeesToPaise(openingCashRupees),
        idempotency_key: makeIdempotencyKey("shift"),
      });
      setOpenShift(sh);
      setSuccess("Cashier shift opened.");
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openShift) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.closeShift(openShift.id, {
        counted_cash_paise: parseRupeesToPaise(countedCashRupees),
        note: closeNote.trim() || undefined,
      });
      setCloseModalOpen(false);
      setCloseNote("");
      setOpenShift(null);
      setSuccess("Cashier shift closed and submitted for supervisor review.");
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const buildOrderPayload = () => {
    const bps = Math.max(0, Math.min(10000, Math.round(Number(discountPct || "0") * 100)));
    return {
      customer_kind: customerKind,
      student_id: customerKind === "student" ? customerUuid.trim() : null,
      staff_user_id: customerKind === "staff" ? customerUuid.trim() : null,
      guest_name: customerKind === "guest" ? guestName.trim() : null,
      counter_id: openShift?.counter_id ?? (shiftCounterId || null),
      idempotency_key: makeIdempotencyKey("ord"),
      lines: cart.map((c) => ({ variant_id: c.variant.id, qty: c.qty })),
      discount_bps: bps > 0 ? bps : undefined,
      discount_reason: bps > 0 ? discountReason.trim() || "POS counter discount" : undefined,
    };
  };

  const handleOneStepCheckout = async () => {
    if (!selectedId || cart.length === 0) return;
    if (paymentMethod === "upi_manual" && !isValidUpiReference(upiRef)) {
      setError("Enter a valid manual UPI reference (4–40 alphanumeric/hyphen characters).");
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const created = await cafeteriaApi.createOrder(selectedId, buildOrderPayload());
      const paid = await cafeteriaApi.checkoutOrder(created.id, {
        confirm_key: makeIdempotencyKey("chk"),
        payment_method: paymentMethod,
        tendered_paise: paymentMethod === "cash" && tenderedRupees ? parseRupeesToPaise(tenderedRupees) : undefined,
        payment_reference: paymentMethod === "upi_manual" ? upiRef.trim() : undefined,
      });
      setCart([]);
      setUpiRef("");
      setTenderedRupees("");
      setDraftOrder(null);
      setSuccess(`Order ${paid.order_no ?? paid.id} completed (${paymentMethod.replace("_", " ")}).`);
      const receipt = await cafeteriaApi.getReceipt(paid.id).catch(() => null);
      if (receipt) setReceiptData(receipt);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDraft = async () => {
    if (!selectedId || cart.length === 0) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const created = await cafeteriaApi.createOrder(selectedId, buildOrderPayload());
      setDraftOrder(created);
      setCart([]);
      setSuccess(`Draft order ${created.order_no ?? created.id} created (server total: ${formatPaise(created.total_paise)}).`);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDraft = async () => {
    if (!draftOrder) return;
    setBusy(true);
    setError(null);
    try {
      const confirmed = await cafeteriaApi.confirmOrder(draftOrder.id, makeIdempotencyKey("cnf"));
      setDraftOrder(confirmed);
      setSuccess("Draft order confirmed. Ready to record payment.");
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePayConfirmed = async () => {
    if (!draftOrder) return;
    if (paymentMethod === "upi_manual" && !isValidUpiReference(upiRef)) {
      setError("Enter a valid manual UPI reference (4–40 alphanumeric/hyphen characters).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const paid = await cafeteriaApi.payOrder(draftOrder.id, {
        payment_method: paymentMethod,
        tendered_paise: paymentMethod === "cash" && tenderedRupees ? parseRupeesToPaise(tenderedRupees) : undefined,
        payment_reference: paymentMethod === "upi_manual" ? upiRef.trim() : undefined,
      });
      setDraftOrder(null);
      setUpiRef("");
      setSuccess(`Order ${paid.order_no ?? paid.id} paid.`);
      const receipt = await cafeteriaApi.getReceipt(paid.id).catch(() => null);
      if (receipt) setReceiptData(receipt);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const tenderedPaise = parseRupeesToPaise(tenderedRupees);
  const changeDuePaise = paymentMethod === "cash" && tenderedPaise > cartTotals.total_paise ? tenderedPaise - cartTotals.total_paise : 0;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Touch-Friendly Point of Sale"
        title="POS & Cashier Terminal"
        subtitle="Open cashier shifts, ring up food variants, apply policy-capped discounts, record cash, unverified UPI references, or student charges, and print receipts."
        actions={
          <>
            <FacilitySelector facilities={facilities} selectedId={selectedId} onChange={setSelectedId} />
            {openShift ? (
              <button type="button" className="caf-btn caf-btn-danger" onClick={() => setCloseModalOpen(true)}>
                Close Shift
              </button>
            ) : null}
          </>
        }
      />

      <BoundaryDisclosure
        title="Honest Payment & Accounting Disclosure"
        text="No online payment gateway is connected. Cash is counted at shift close; UPI Manual stores an unverified transaction reference (payment_verified: false); Student Charge records a receivable settled manually against an M11 invoice. M12 accounting_state remains not_posted."
      />
      <AllergenNoticeBanner notice={allergenNotice} />
      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {loading ? (
        <Panel title="Loading POS terminal">
          <LoadingBlock />
        </Panel>
      ) : (
        <>
          {!canPos ? <CapabilityNotice required="pos" /> : null}

          {!openShift ? (
            <Panel title="Open Cashier Shift" subtitle="An open shift at a POS counter is required before recording cash sales.">
              <form className="caf-form-grid" onSubmit={handleOpenShift}>
                <div className="caf-field">
                  <label className="caf-label">POS Counter</label>
                  <select className="caf-select" value={shiftCounterId} onChange={(e) => setShiftCounterId(e.target.value)} required>
                    <option value="">Select counter</option>
                    {(facilityDetail?.counters ?? []).map((c) => (
                      <option key={c.id} value={c.id}>{c.name} ({c.code})</option>
                    ))}
                  </select>
                </div>
                <div className="caf-field">
                  <label className="caf-label">Opening Float Cash (₹)</label>
                  <input className="caf-input caf-num" value={openingCashRupees} onChange={(e) => setOpeningCashRupees(e.target.value)} required />
                </div>
                <div className="flex items-end">
                  <button type="submit" className="caf-btn caf-btn-gold w-full caf-touch-btn" disabled={busy || !canPos || !selectedId}>
                    Open Cashier Shift
                  </button>
                </div>
              </form>
            </Panel>
          ) : (
            <div className="caf-alert caf-alert-success">
              <div>
                <strong>Active Shift Open:</strong> Opened {formatDateTimeIst(openShift.opened_at)} · Opening Float{" "}
                <span className="caf-num font-bold">{formatPaise(openShift.opening_cash_paise)}</span>
              </div>
              <StatusBadge status="open" />
            </div>
          )}

          {draftOrder ? (
            <Panel
              title={`Active Draft / Confirmed Order — ${draftOrder.order_no ?? draftOrder.id}`}
              subtitle={`Server-authoritative total: ${formatPaise(draftOrder.total_paise)} · Status: ${draftOrder.status}`}
            >
              <div className="flex flex-wrap gap-2">
                {draftOrder.status === "draft" ? (
                  <button type="button" className="caf-btn caf-btn-primary" disabled={busy} onClick={() => void handleConfirmDraft()}>
                    1. Confirm Order
                  </button>
                ) : null}
                {draftOrder.status === "confirmed" ? (
                  <button type="button" className="caf-btn caf-btn-gold" disabled={busy} onClick={() => void handlePayConfirmed()}>
                    2. Record Payment ({paymentMethod.replace("_", " ")})
                  </button>
                ) : null}
                <button type="button" className="caf-btn caf-btn-secondary" onClick={() => setDraftOrder(null)}>
                  Dismiss
                </button>
              </div>
            </Panel>
          ) : null}

          <div className="caf-pos-grid">
            <Panel
              title="Menu Items"
              subtitle="Tap any portion button to add to cart."
              actions={
                <input
                  className="caf-input min-w-[200px]"
                  placeholder="Search item or code..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              }
            >
              <div className="flex flex-wrap gap-1.5 mb-3">
                <button
                  type="button"
                  className={`caf-btn caf-btn-sm ${activeCategoryId === "" ? "caf-btn-primary" : "caf-btn-secondary"}`}
                  onClick={() => setActiveCategoryId("")}
                >
                  All Categories
                </button>
                {categories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`caf-btn caf-btn-sm ${activeCategoryId === c.id ? "caf-btn-primary" : "caf-btn-secondary"}`}
                    onClick={() => setActiveCategoryId(c.id)}
                  >
                    {c.name}
                  </button>
                ))}
              </div>

              {filteredItems.length === 0 ? (
                <EmptyState title="No matching active items" description="Add priced variants in Food Catalogue & Menus first." />
              ) : (
                <div className="caf-pos-item-grid">
                  {filteredItems.map((item) => (
                    <div key={item.id} className="caf-pos-tile">
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-sm text-[#10243D]">{item.name}</span>
                          <StatusBadge status={item.diet} />
                        </div>
                        <div className="text-[11px] text-[#52647C] mt-0.5">
                          {item.code} · Tax {(item.tax_bps / 100).toFixed(1)}% {item.tax_inclusive ? "incl." : "excl."}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {(item.variants ?? [])
                          .filter((v) => v.status === "active")
                          .map((v) => (
                            <button
                              key={v.id}
                              type="button"
                              className="caf-btn caf-btn-sm caf-btn-secondary caf-touch-btn flex-1"
                              onClick={() => addToCart(item, v)}
                            >
                              <span>{v.label}</span>
                              <strong className="caf-num">{formatPaise(v.price_paise)}</strong>
                            </button>
                          ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Current Order Cart" subtitle="Client-side preview; server calculates authoritative totals on checkout.">
              <div className="flex flex-col gap-3">
                <div className="caf-form-grid">
                  <div className="caf-field">
                    <label className="caf-label">Customer</label>
                    <select className="caf-select" value={customerKind} onChange={(e) => setCustomerKind(e.target.value as SubjectKind)}>
                      <option value="guest">Walk-in / Guest</option>
                      <option value="student">Student</option>
                      <option value="staff">Staff</option>
                    </select>
                  </div>
                  {customerKind === "guest" ? (
                    <div className="caf-field">
                      <label className="caf-label">Guest Name</label>
                      <input className="caf-input" value={guestName} onChange={(e) => setGuestName(e.target.value)} />
                    </div>
                  ) : (
                    <div className="caf-field">
                      <label className="caf-label">{customerKind === "student" ? "Student" : "Staff member"}</label>
                      <PersonSelect kind={customerKind === "student" ? "student" : "staff"} idField="user" className="caf-input font-mono" value={customerUuid} onChange={setCustomerUuid} />
                    </div>
                  )}
                </div>

                {cart.length === 0 ? (
                  <EmptyState title="Cart is empty" description="Tap items on the left to build an order." />
                ) : (
                  <div className="flex flex-col gap-2">
                    {cart.map((c) => (
                      <div key={c.variant.id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-[#10243D]/12 bg-white">
                        <div>
                          <div className="text-sm font-semibold text-[#10243D]">{c.item.name}</div>
                          <div className="text-xs text-[#52647C] caf-num">
                            {c.variant.label} · {formatPaise(c.variant.price_paise)} × {c.qty}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button type="button" className="caf-btn caf-btn-sm caf-btn-secondary caf-touch-btn" onClick={() => updateCartQty(c.variant.id, -1)}>
                            −
                          </button>
                          <span className="caf-num font-bold px-2">{c.qty}</span>
                          <button type="button" className="caf-btn caf-btn-sm caf-btn-secondary caf-touch-btn" onClick={() => updateCartQty(c.variant.id, 1)}>
                            +
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="caf-form-grid">
                  <div className="caf-field">
                    <label className="caf-label">Discount (%)</label>
                    <input className="caf-input caf-num" type="number" min="0" max="100" step="0.5" value={discountPct} onChange={(e) => setDiscountPct(e.target.value)} />
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Payment Method</label>
                    <select className="caf-select" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
                      <option value="cash">Cash (Drawer)</option>
                      <option value="upi_manual">UPI Manual (Unverified Ref)</option>
                      <option value="student_charge">Student Charge (M11 Receivable)</option>
                    </select>
                  </div>
                </div>

                {Number(discountPct || "0") > 0 ? (
                  <div className="caf-field">
                    <label className="caf-label">Discount Reason</label>
                    <input className="caf-input" placeholder="Staff / promotional discount" value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} />
                  </div>
                ) : null}

                {paymentMethod === "cash" ? (
                  <div className="caf-field">
                    <label className="caf-label">Cash Tendered (₹)</label>
                    <input className="caf-input caf-num" placeholder="Optional" value={tenderedRupees} onChange={(e) => setTenderedRupees(e.target.value)} />
                  </div>
                ) : null}

                {paymentMethod === "upi_manual" ? (
                  <div className="caf-field">
                    <label className="caf-label">Manual UPI Reference (4–40 chars, unverified)</label>
                    <input className="caf-input font-mono" placeholder="UTR1234567890" value={upiRef} onChange={(e) => setUpiRef(e.target.value)} />
                  </div>
                ) : null}

                <div className="p-3 rounded-xl bg-[#FAFBFD] border border-[#10243D]/12 flex flex-col gap-1 text-sm">
                  <div className="flex justify-between">
                    <span className="text-[#52647C]">Gross</span>
                    <span className="caf-num">{formatPaise(cartTotals.gross_paise)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#52647C]">Discount</span>
                    <span className="caf-num">−{formatPaise(cartTotals.discount_paise)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#52647C]">Tax</span>
                    <span className="caf-num">{formatPaise(cartTotals.tax_paise)}</span>
                  </div>
                  <div className="flex justify-between text-base font-bold text-[#10243D] pt-1 border-t border-[#10243D]/10">
                    <span>Estimated Total</span>
                    <span className="caf-num">{formatPaise(cartTotals.total_paise)}</span>
                  </div>
                  {changeDuePaise > 0 ? (
                    <div className="flex justify-between text-xs text-[#0f766e] font-semibold">
                      <span>Change Due</span>
                      <span className="caf-num">{formatPaise(changeDuePaise)}</span>
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    className="caf-btn caf-btn-gold caf-touch-btn w-full"
                    disabled={busy || !canPos || cart.length === 0 || !selectedId}
                    onClick={() => void handleOneStepCheckout()}
                  >
                    Checkout &amp; Record Payment ({formatPaise(cartTotals.total_paise)})
                  </button>
                  <button
                    type="button"
                    className="caf-btn caf-btn-secondary w-full"
                    disabled={busy || !canPos || cart.length === 0 || !selectedId}
                    onClick={() => void handleCreateDraft()}
                  >
                    Save as Draft Order (Two-Step Confirm &amp; Pay)
                  </button>
                </div>
              </div>
            </Panel>
          </div>
        </>
      )}

      <ModalShell open={closeModalOpen} title="Close Cashier Shift" onClose={() => setCloseModalOpen(false)}>
        <form className="flex flex-col gap-3" onSubmit={handleCloseShift}>
          <div className="caf-field">
            <label className="caf-label">Counted Drawer Cash (₹)</label>
            <input className="caf-input caf-num" value={countedCashRupees} onChange={(e) => setCountedCashRupees(e.target.value)} required />
          </div>
          <div className="caf-field">
            <label className="caf-label">Variance / Handover Note (optional)</label>
            <input className="caf-input" value={closeNote} onChange={(e) => setCloseNote(e.target.value)} />
          </div>
          <button type="submit" className="caf-btn caf-btn-danger self-start" disabled={busy}>
            Confirm Shift Close
          </button>
        </form>
      </ModalShell>

      <ModalShell open={Boolean(receiptData)} title="Printable POS Receipt" onClose={() => setReceiptData(null)}>
        <div className="flex flex-col gap-3">
          <pre className="text-xs font-mono whitespace-pre-wrap break-all bg-[#FAFBFD] p-3 rounded-lg border border-[#10243D]/12 m-0">
            {JSON.stringify(receiptData, null, 2)}
          </pre>
          <div className="flex gap-2 caf-no-print">
            <button type="button" className="caf-btn caf-btn-primary" onClick={() => window.print()}>
              Print Receipt
            </button>
            <button type="button" className="caf-btn caf-btn-secondary" onClick={() => setReceiptData(null)}>
              Done
            </button>
          </div>
        </div>
      </ModalShell>
    </div>
  );
}
