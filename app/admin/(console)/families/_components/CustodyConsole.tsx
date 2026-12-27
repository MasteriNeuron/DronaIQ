"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Lock,
  Plus,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldOff,
  XCircle,
} from "lucide-react";
import type { FamilyDirectory } from "../_lib/directory";
import {
  FAM_CATEGORIES,
  FAM_CASE_KINDS,
  FAM_ORDER_KINDS,
  FAM_RESTRICTION_KINDS,
  FamilyApiError,
  famFetch,
  formatDate,
  formatDateTime,
  humanize,
  isPrincipalRole,
  labelOf,
  validatePrivateStorageKey,
  type CustodyOrderRow,
  type CustodyRestrictionRow,
  type FamCategory,
  type FamilyCaseRow,
} from "../_lib/api";
import {
  FamilyAlert,
  FamilyCard,
  FamilyDrawer,
  FamilyEmpty,
  FamilyField,
  FamilyModal,
  FamilySkeleton,
  FamilyTable,
  FamilyTd,
  SegmentedTabs,
  StatusPill,
  m4BtnDanger,
  m4BtnDangerSolid,
  m4BtnGhost,
  m4BtnGold,
  m4BtnPrimary,
  m4Input,
  type PillTone,
} from "./FamilyUI";
import { istToday } from "@/lib/admin/format";

type TabId = "orders" | "cases";

function orderTone(status: string): PillTone {
  if (status === "active") return "bad";
  if (status === "draft" || status === "end_requested") return "warn";
  if (status === "ended" || status === "expired" || status === "cancelled") return "neutral";
  return "neutral";
}

function severityTone(sev: string): PillTone {
  if (sev === "critical" || sev === "high") return "bad";
  if (sev === "medium") return "warn";
  return "neutral";
}

export function CustodyConsole({ role, directory }: { role: string; directory: FamilyDirectory }) {
  const principal = isPrincipalRole(role);
  const [tab, setTab] = useState<TabId>(principal ? "orders" : "cases");

  const [orders, setOrders] = useState<CustodyOrderRow[]>([]);
  const [restrictions, setRestrictions] = useState<CustodyRestrictionRow[]>([]);
  const [cases, setCases] = useState<FamilyCaseRow[]>([]);
  const [loading, setLoading] = useState(principal);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [orderStatusFilter, setOrderStatusFilter] = useState("all");
  const [caseStatusFilter, setCaseStatusFilter] = useState("all");

  // New Custody Order modal
  const [showNewOrder, setShowNewOrder] = useState(false);
  const [ordStudentId, setOrdStudentId] = useState(directory.students[0]?.id ?? "");
  const [ordKind, setOrdKind] = useState<(typeof FAM_ORDER_KINDS)[number]>("court_order");
  const [ordRef, setOrdRef] = useState("");
  const [ordIssuedBy, setOrdIssuedBy] = useState("");
  const [ordFrom, setOrdFrom] = useState(() => istToday());
  const [ordTo, setOrdTo] = useState("");
  const [ordDocRef, setOrdDocRef] = useState("");
  const [ordSummary, setOrdSummary] = useState("");

  // Selected Order Drawer
  const [selectedOrder, setSelectedOrder] = useState<CustodyOrderRow | null>(null);
  const [resGuardianId, setResGuardianId] = useState(directory.guardians[0]?.id ?? "");
  const [resKind, setResKind] = useState<(typeof FAM_RESTRICTION_KINDS)[number]>("no_pickup");
  const [resCategories, setResCategories] = useState<FamCategory[]>([]);
  const [resBlocksEmergency, setResBlocksEmergency] = useState(false);
  const [resNote, setResNote] = useState("");
  const [endReason, setEndReason] = useState("");

  // Open Case modal (available to admin_staff + principal)
  const [showNewCase, setShowNewCase] = useState(false);
  const [caseKind, setCaseKind] = useState<(typeof FAM_CASE_KINDS)[number]>("custody_dispute");
  const [caseStudentId, setCaseStudentId] = useState(directory.students[0]?.id ?? "");
  const [caseGuardianId, setCaseGuardianId] = useState("");
  const [caseSeverity, setCaseSeverity] = useState<"low" | "medium" | "high" | "critical">("high");
  const [caseSummary, setCaseSummary] = useState("");
  const [caseProtectiveHold, setCaseProtectiveHold] = useState(false);

  // Selected Case Drawer (Principal)
  const [selectedCase, setSelectedCase] = useState<FamilyCaseRow | null>(null);
  const [caseNote, setCaseNote] = useState("");
  const [holdReason, setHoldReason] = useState("");
  const [escalateNote, setEscalateNote] = useState("");
  const [resolveOutcome, setResolveOutcome] = useState<"restore_link" | "revoke_link" | "no_change">("no_change");
  const [resolveText, setResolveText] = useState("");

  const loadAll = useCallback(async () => {
    if (!principal) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [ordRes, restRes, caseRes] = await Promise.all([
        famFetch<{ items: CustodyOrderRow[] }>("/api/v1/family/guardians/lists/custody_orders?limit=200"),
        famFetch<{ items: CustodyRestrictionRow[] }>("/api/v1/family/guardians/lists/custody_restrictions?limit=300"),
        famFetch<FamilyCaseRow[] | { items: FamilyCaseRow[] }>("/api/v1/family/guardians/cases?limit=100"),
      ]);
      setOrders(ordRes.items ?? []);
      setRestrictions(restRes.items ?? []);
      setCases(Array.isArray(caseRes) ? caseRes : (caseRes.items ?? []));
    } catch (e) {
      setError(e instanceof FamilyApiError ? e.message : "Could not load custody & safeguarding records.");
    } finally {
      setLoading(false);
    }
  }, [principal]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAll();
    });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const filteredOrders = useMemo(
    () => orders.filter((o) => orderStatusFilter === "all" || o.status === orderStatusFilter),
    [orders, orderStatusFilter],
  );

  const filteredCases = useMemo(
    () => cases.filter((c) => caseStatusFilter === "all" || c.status === caseStatusFilter),
    [cases, caseStatusFilter],
  );

  const orderRestrictions = useMemo(
    () => (selectedOrder ? restrictions.filter((r) => r.order_id === selectedOrder.id) : []),
    [restrictions, selectedOrder],
  );

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    if (ordDocRef.trim()) {
      const keyErr = validatePrivateStorageKey(ordDocRef);
      if (keyErr) {
        setFeedback({ tone: "error", text: keyErr });
        return;
      }
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch("/api/v1/family/guardians/custody-orders", {
        method: "POST",
        body: JSON.stringify({
          student_id: ordStudentId,
          order_kind: ordKind,
          order_ref: ordRef.trim(),
          issued_by: ordIssuedBy.trim(),
          effective_from: ordFrom,
          effective_to: ordTo || null,
          document_ref: ordDocRef.trim() || null,
          summary: ordSummary.trim(),
        }),
      });
      setFeedback({ tone: "success", text: "Draft custody order created. Add restrictions and activate via maker-checker." });
      setShowNewOrder(false);
      setOrdRef("");
      setOrdIssuedBy("");
      setOrdTo("");
      setOrdDocRef("");
      setOrdSummary("");
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not create custody order." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddRestriction(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedOrder || !resGuardianId) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/custody-orders/${selectedOrder.id}/restrictions`, {
        method: "POST",
        body: JSON.stringify({
          guardian_id: resGuardianId,
          kind: resKind,
          categories: resKind === "category_block" ? resCategories : [],
          blocks_emergency: resBlocksEmergency,
          note: resNote.trim() || null,
        }),
      });
      setFeedback({ tone: "success", text: "Restriction added to custody order." });
      setResNote("");
      setResCategories([]);
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not add restriction." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOrderAction(action: "activate" | "cancel" | "end-request" | "end-approve" | "end-reject") {
    if (!selectedOrder) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      if (action === "activate" || action === "cancel") {
        await famFetch(`/api/v1/family/guardians/custody-orders/${selectedOrder.id}/${action}`, { method: "POST" });
      } else if (action === "end-request") {
        if (endReason.trim().length < 3) {
          setFeedback({ tone: "error", text: "Enter a reason (minimum 3 characters) to request ending this order." });
          setSubmitting(false);
          return;
        }
        await famFetch(`/api/v1/family/guardians/custody-orders/${selectedOrder.id}/end-request`, {
          method: "POST",
          body: JSON.stringify({ reason: endReason.trim() }),
        });
      } else {
        await famFetch(`/api/v1/family/guardians/custody-orders/${selectedOrder.id}/end-decision`, {
          method: "POST",
          body: JSON.stringify({ decision: action === "end-approve" ? "approve" : "reject" }),
        });
      }
      setFeedback({ tone: "success", text: `Custody order action (${action}) succeeded.` });
      setSelectedOrder(null);
      setEndReason("");
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Custody order action failed." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleExpireOrders() {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await famFetch<{ expired?: number }>("/api/v1/family/guardians/custody-orders/expire", {
        method: "POST",
      });
      setFeedback({ tone: "info", text: `Overdue custody order sweep finished (${res.expired ?? 0} expired).` });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not expire overdue orders." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOpenCase(e: React.FormEvent) {
    e.preventDefault();
    if (caseSummary.trim().length < 10) {
      setFeedback({ tone: "error", text: "Case summary must be at least 10 characters." });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch("/api/v1/family/guardians/cases", {
        method: "POST",
        body: JSON.stringify({
          kind: caseKind,
          student_id: caseStudentId,
          guardian_id: caseGuardianId || null,
          severity: caseSeverity,
          summary: caseSummary.trim(),
          protective_hold: caseProtectiveHold,
        }),
      });
      setFeedback({ tone: "success", text: "Dispute / safeguarding case opened and routed to Principal review." });
      setShowNewCase(false);
      setCaseSummary("");
      setCaseProtectiveHold(false);
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not open case." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCaseAction(action: "note" | "hold_on" | "hold_off" | "escalate" | "resolve") {
    if (!selectedCase) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      if (action === "note") {
        await famFetch(`/api/v1/family/guardians/cases/${selectedCase.id}/notes`, {
          method: "POST",
          body: JSON.stringify({ note: caseNote.trim() }),
        });
        setCaseNote("");
        setFeedback({ tone: "success", text: "Case note recorded." });
      } else if (action === "hold_on" || action === "hold_off") {
        await famFetch(`/api/v1/family/guardians/cases/${selectedCase.id}/hold`, {
          method: "POST",
          body: JSON.stringify({ hold: action === "hold_on", reason: holdReason.trim() }),
        });
        setHoldReason("");
        setFeedback({ tone: "success", text: action === "hold_on" ? "Protective hold enabled." : "Protective hold lifted." });
      } else if (action === "escalate") {
        await famFetch(`/api/v1/family/guardians/cases/${selectedCase.id}/escalate`, {
          method: "POST",
          body: JSON.stringify({ note: escalateNote.trim() }),
        });
        setEscalateNote("");
        setFeedback({ tone: "success", text: "Case escalated for safeguarding handoff." });
      } else {
        await famFetch(`/api/v1/family/guardians/cases/${selectedCase.id}/resolve`, {
          method: "POST",
          body: JSON.stringify({ outcome: resolveOutcome, resolution: resolveText.trim() }),
        });
        setResolveText("");
        setSelectedCase(null);
        setFeedback({ tone: "success", text: "Case resolved." });
      }
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Case action failed." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {!principal ? (
        <FamilyAlert tone="warn">
          Custody orders, guardian restrictions, and safeguarding case queues are restricted to the Principal role. As
          school office staff, you can still open a new dispute or safeguarding case for immediate Principal review.
        </FamilyAlert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          ariaLabel="Custody and safeguarding sections"
          value={tab}
          onChange={setTab}
          items={[
            { id: "orders", label: "Custody orders", icon: <Scale className="h-4 w-4" />, count: orders.length },
            { id: "cases", label: "Dispute & safeguarding cases", icon: <ShieldAlert className="h-4 w-4" />, count: cases.length },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          {principal ? (
            <button type="button" onClick={() => void loadAll()} className={m4BtnGhost} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          ) : null}
          {principal && tab === "orders" ? (
            <>
              <button type="button" onClick={() => void handleExpireOrders()} disabled={submitting} className={m4BtnGhost}>
                <Clock className="h-4 w-4" />
                Expire overdue
              </button>
              <button type="button" onClick={() => setShowNewOrder(true)} className={m4BtnPrimary}>
                <Plus className="h-4 w-4" />
                New custody order
              </button>
            </>
          ) : null}
          {tab === "cases" ? (
            <button type="button" onClick={() => setShowNewCase(true)} className={m4BtnDangerSolid}>
              <AlertTriangle className="h-4 w-4" />
              Open safeguarding case
            </button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <FamilyAlert tone={feedback.tone} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </FamilyAlert>
      ) : null}
      {error ? <FamilyAlert tone="error">{error}</FamilyAlert> : null}

      {tab === "orders" ? (
        !principal ? (
          <FamilyCard title="Principal-only access" icon={<Lock className="h-4 w-4" />}>
            <FamilyEmpty
              icon={<Lock className="h-5 w-5" />}
              title="Custody orders are restricted to the Principal"
              description="Switch to the Dispute & safeguarding cases tab if you need to log a new concern for Principal action."
            />
          </FamilyCard>
        ) : (
          <FamilyCard
            title="Custody & restricted-access orders"
            subtitle="Active orders immediately override guardian pickup, communication, and portal access"
            icon={<Scale className="h-4 w-4" />}
            action={
              <select
                aria-label="Filter custody orders by status"
                value={orderStatusFilter}
                onChange={(e) => setOrderStatusFilter(e.target.value)}
                className={`${m4Input} w-44 py-2`}
              >
                <option value="all">All statuses</option>
                <option value="draft">Draft</option>
                <option value="active">Active</option>
                <option value="end_requested">End requested</option>
                <option value="ended">Ended</option>
                <option value="expired">Expired</option>
                <option value="cancelled">Cancelled</option>
              </select>
            }
          >
            {loading ? (
              <FamilySkeleton rows={4} />
            ) : filteredOrders.length === 0 ? (
              <FamilyEmpty
                icon={<Scale className="h-5 w-5" />}
                title="No custody orders found"
                description="Record court orders or school protective directives here."
              />
            ) : (
              <FamilyTable head={["Student", "Reference & Kind", "Issued By", "Effective Window", "Status", ""]}>
                {filteredOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/70">
                    <FamilyTd className="font-medium text-adm-navy">
                      {labelOf(directory.studentLabels, o.student_id)}
                    </FamilyTd>
                    <FamilyTd>
                      <div className="font-medium text-slate-900">{o.order_ref}</div>
                      <div className="text-xs capitalize text-slate-500">{humanize(o.order_kind)}</div>
                    </FamilyTd>
                    <FamilyTd className="text-slate-700">{o.issued_by}</FamilyTd>
                    <FamilyTd className="text-xs text-slate-600">
                      {formatDate(o.effective_from)} → {o.effective_to ? formatDate(o.effective_to) : "Open-ended"}
                    </FamilyTd>
                    <FamilyTd>
                      <StatusPill tone={orderTone(o.status)}>{humanize(o.status)}</StatusPill>
                    </FamilyTd>
                    <FamilyTd className="text-right">
                      <button type="button" onClick={() => setSelectedOrder(o)} className={m4BtnGhost}>
                        Manage
                      </button>
                    </FamilyTd>
                  </tr>
                ))}
              </FamilyTable>
            )}
          </FamilyCard>
        )
      ) : null}

      {tab === "cases" ? (
        !principal ? (
          <FamilyCard title="Log a dispute or safeguarding case" icon={<ShieldAlert className="h-4 w-4" />}>
            <FamilyEmpty
              icon={<ShieldAlert className="h-5 w-5" />}
              title="Case queue is restricted to the Principal"
              description="Click 'Open safeguarding case' above to escalate a relationship dispute, custody conflict, or safeguarding concern."
              action={
                <button type="button" onClick={() => setShowNewCase(true)} className={m4BtnDangerSolid}>
                  <AlertTriangle className="h-4 w-4" />
                  Open safeguarding case
                </button>
              }
            />
          </FamilyCard>
        ) : (
          <FamilyCard
            title="Dispute & safeguarding cases"
            subtitle="Track investigations, protective holds, escalations, and final link outcomes"
            icon={<ShieldAlert className="h-4 w-4" />}
            action={
              <select
                aria-label="Filter cases by status"
                value={caseStatusFilter}
                onChange={(e) => setCaseStatusFilter(e.target.value)}
                className={`${m4Input} w-44 py-2`}
              >
                <option value="all">All statuses</option>
                <option value="open">Open</option>
                <option value="escalated">Escalated</option>
                <option value="resolved">Resolved</option>
              </select>
            }
          >
            {loading ? (
              <FamilySkeleton rows={4} />
            ) : filteredCases.length === 0 ? (
              <FamilyEmpty icon={<ShieldAlert className="h-5 w-5" />} title="No cases in this view" />
            ) : (
              <FamilyTable head={["Student", "Kind & Severity", "Protective Hold", "Status", "Opened", ""]}>
                {filteredCases.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <FamilyTd>
                      <div className="font-medium text-adm-navy">{labelOf(directory.studentLabels, c.student_id)}</div>
                      {c.guardian_id ? (
                        <div className="text-xs text-slate-500">
                          Guardian: {labelOf(directory.guardianLabels, c.guardian_id)}
                        </div>
                      ) : null}
                    </FamilyTd>
                    <FamilyTd>
                      <div className="text-xs font-medium capitalize text-slate-800">{humanize(c.kind)}</div>
                      <div className="mt-1">
                        <StatusPill tone={severityTone(c.severity)}>{c.severity}</StatusPill>
                      </div>
                    </FamilyTd>
                    <FamilyTd>
                      <StatusPill tone={c.protective_hold ? "bad" : "neutral"}>
                        {c.protective_hold ? "Hold active" : "No hold"}
                      </StatusPill>
                    </FamilyTd>
                    <FamilyTd>
                      <StatusPill tone={c.status === "resolved" ? "ok" : "warn"}>{humanize(c.status)}</StatusPill>
                    </FamilyTd>
                    <FamilyTd className="text-xs text-slate-500">{formatDateTime(c.created_at)}</FamilyTd>
                    <FamilyTd className="text-right">
                      <button type="button" onClick={() => setSelectedCase(c)} className={m4BtnGhost}>
                        Manage
                      </button>
                    </FamilyTd>
                  </tr>
                ))}
              </FamilyTable>
            )}
          </FamilyCard>
        )
      ) : null}

      {/* New Custody Order Modal */}
      {showNewOrder ? (
        <FamilyModal
          title="Record custody order"
          subtitle="Starts in draft so you can attach guardian restrictions before maker-checker activation."
          onClose={() => setShowNewOrder(false)}
        >
          <form onSubmit={handleCreateOrder} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Student">
                <select value={ordStudentId} onChange={(e) => setOrdStudentId(e.target.value)} className={m4Input} required>
                  <option value="">Select student…</option>
                  {directory.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </FamilyField>
              <FamilyField label="Order kind">
                <select
                  value={ordKind}
                  onChange={(e) => setOrdKind(e.target.value as (typeof FAM_ORDER_KINDS)[number])}
                  className={m4Input}
                >
                  {FAM_ORDER_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {humanize(k)}
                    </option>
                  ))}
                </select>
              </FamilyField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Order reference">
                <input
                  value={ordRef}
                  onChange={(e) => setOrdRef(e.target.value)}
                  placeholder="FC/2026/1142"
                  className={m4Input}
                  required
                />
              </FamilyField>
              <FamilyField label="Issued by">
                <input
                  value={ordIssuedBy}
                  onChange={(e) => setOrdIssuedBy(e.target.value)}
                  placeholder="Family Court, Lucknow"
                  className={m4Input}
                  required
                />
              </FamilyField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Effective from">
                <input type="date" value={ordFrom} onChange={(e) => setOrdFrom(e.target.value)} className={m4Input} required />
              </FamilyField>
              <FamilyField label="Effective to (optional)">
                <input type="date" value={ordTo} onChange={(e) => setOrdTo(e.target.value)} className={m4Input} />
              </FamilyField>
            </div>
            <FamilyField label="Private document storage key (optional)">
              <input
                value={ordDocRef}
                onChange={(e) => setOrdDocRef(e.target.value)}
                placeholder="fam/custody/2026/order-1142.pdf"
                className={m4Input}
              />
            </FamilyField>
            <FamilyField label="Summary">
              <textarea
                rows={3}
                value={ordSummary}
                onChange={(e) => setOrdSummary(e.target.value)}
                placeholder="Summarize custody & pickup terms…"
                className={m4Input}
                required
              />
            </FamilyField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowNewOrder(false)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m4BtnPrimary}>
                {submitting ? "Creating…" : "Create draft order"}
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* Custody Order Drawer */}
      {selectedOrder ? (
        <FamilyDrawer
          title={`Order ${selectedOrder.order_ref}`}
          subtitle={
            <span className="flex flex-wrap items-center gap-2 pt-1">
              <StatusPill tone={orderTone(selectedOrder.status)}>{humanize(selectedOrder.status)}</StatusPill>
              <span>{labelOf(directory.studentLabels, selectedOrder.student_id)}</span>
              <span>· {selectedOrder.issued_by}</span>
            </span>
          }
          onClose={() => setSelectedOrder(null)}
        >
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-sm text-slate-700">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Order summary</div>
            <p className="mt-1.5 leading-relaxed">{selectedOrder.summary}</p>
          </div>

          {/* Existing restrictions */}
          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Attached guardian restrictions ({orderRestrictions.length})
            </div>
            {orderRestrictions.length === 0 ? (
              <p className="text-xs text-slate-500">No guardian restrictions attached yet.</p>
            ) : (
              <ul className="space-y-2">
                {orderRestrictions.map((r) => (
                  <li key={r.id} className="rounded-xl border border-rose-200/70 bg-rose-50/40 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-adm-navy">
                        {labelOf(directory.guardianLabels, r.guardian_id)}
                      </span>
                      <StatusPill tone="bad">{humanize(r.kind)}</StatusPill>
                    </div>
                    {r.categories.length > 0 ? (
                      <div className="mt-1 text-slate-600">Blocked categories: {r.categories.map(humanize).join(", ")}</div>
                    ) : null}
                    {r.blocks_emergency ? (
                      <div className="mt-1 font-medium text-rose-700">Blocks emergency contact too</div>
                    ) : null}
                    {r.note ? <div className="mt-1 text-slate-600">{r.note}</div> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Add restriction form (draft orders) */}
          {selectedOrder.status === "draft" ? (
            <form onSubmit={handleAddRestriction} className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Add guardian restriction</div>
              <div className="grid gap-3 sm:grid-cols-2">
                <FamilyField label="Guardian">
                  <select
                    value={resGuardianId}
                    onChange={(e) => setResGuardianId(e.target.value)}
                    className={m4Input}
                    required
                  >
                    <option value="">Select guardian…</option>
                    {directory.guardians.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.full_name}
                      </option>
                    ))}
                  </select>
                </FamilyField>
                <FamilyField label="Restriction kind">
                  <select
                    value={resKind}
                    onChange={(e) => setResKind(e.target.value as (typeof FAM_RESTRICTION_KINDS)[number])}
                    className={m4Input}
                  >
                    {FAM_RESTRICTION_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {humanize(k)}
                      </option>
                    ))}
                  </select>
                </FamilyField>
              </div>
              {resKind === "category_block" ? (
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {FAM_CATEGORIES.map((c) => (
                    <label key={c} className="inline-flex items-center gap-1.5 text-xs capitalize text-slate-700">
                      <input
                        type="checkbox"
                        checked={resCategories.includes(c)}
                        onChange={(e) =>
                          setResCategories((prev) =>
                            e.target.checked ? [...prev, c] : prev.filter((item) => item !== c),
                          )
                        }
                      />
                      {humanize(c)}
                    </label>
                  ))}
                </div>
              ) : null}
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={resBlocksEmergency}
                  onChange={(e) => setResBlocksEmergency(e.target.checked)}
                />
                Also block emergency contact access
              </label>
              <FamilyField label="Note (optional)">
                <input
                  value={resNote}
                  onChange={(e) => setResNote(e.target.value)}
                  placeholder="Court clause or pickup gate instruction"
                  className={m4Input}
                />
              </FamilyField>
              <button type="submit" disabled={submitting} className={m4BtnGhost}>
                <Plus className="h-4 w-4" />
                Attach restriction
              </button>
            </form>
          ) : null}

          {/* Lifecycle controls */}
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-amber-900">Order lifecycle</div>
            {selectedOrder.status === "draft" ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleOrderAction("activate")}
                  className={m4BtnPrimary}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Activate order (maker-checker)
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleOrderAction("cancel")}
                  className={m4BtnDanger}
                >
                  <XCircle className="h-4 w-4" />
                  Cancel draft
                </button>
              </div>
            ) : null}
            {selectedOrder.status === "active" ? (
              <div className="space-y-2.5">
                <FamilyField label="Reason to end order">
                  <input
                    value={endReason}
                    onChange={(e) => setEndReason(e.target.value)}
                    placeholder="Superseding court order received…"
                    className={m4Input}
                  />
                </FamilyField>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleOrderAction("end-request")}
                  className={m4BtnDanger}
                >
                  Request end of order
                </button>
              </div>
            ) : null}
            {selectedOrder.status === "end_requested" ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleOrderAction("end-approve")}
                  className={m4BtnPrimary}
                >
                  Approve ending order
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleOrderAction("end-reject")}
                  className={m4BtnDanger}
                >
                  Reject end request
                </button>
              </div>
            ) : null}
          </div>
        </FamilyDrawer>
      ) : null}

      {/* New Case Modal */}
      {showNewCase ? (
        <FamilyModal
          title="Open dispute or safeguarding case"
          subtitle="Logs a formal case and optionally applies an immediate protective hold."
          onClose={() => setShowNewCase(false)}
        >
          <form onSubmit={handleOpenCase} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Case kind">
                <select
                  value={caseKind}
                  onChange={(e) => setCaseKind(e.target.value as (typeof FAM_CASE_KINDS)[number])}
                  className={m4Input}
                >
                  {FAM_CASE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {humanize(k)}
                    </option>
                  ))}
                </select>
              </FamilyField>
              <FamilyField label="Severity">
                <select
                  value={caseSeverity}
                  onChange={(e) => setCaseSeverity(e.target.value as "low" | "medium" | "high" | "critical")}
                  className={m4Input}
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </FamilyField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Student">
                <select value={caseStudentId} onChange={(e) => setCaseStudentId(e.target.value)} className={m4Input} required>
                  <option value="">Select student…</option>
                  {directory.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </FamilyField>
              <FamilyField label="Guardian (optional)">
                <select value={caseGuardianId} onChange={(e) => setCaseGuardianId(e.target.value)} className={m4Input}>
                  <option value="">None / unspecified</option>
                  {directory.guardians.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.full_name}
                    </option>
                  ))}
                </select>
              </FamilyField>
            </div>
            <FamilyField label="Case summary (min 10 characters)">
              <textarea
                rows={3}
                value={caseSummary}
                onChange={(e) => setCaseSummary(e.target.value)}
                placeholder="Describe the dispute or safeguarding concern factually…"
                className={m4Input}
                required
              />
            </FamilyField>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-rose-800">
              <input
                type="checkbox"
                checked={caseProtectiveHold}
                onChange={(e) => setCaseProtectiveHold(e.target.checked)}
              />
              Apply immediate protective hold on guardian access
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowNewCase(false)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m4BtnDangerSolid}>
                {submitting ? "Opening…" : "Open case"}
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* Case Management Drawer */}
      {selectedCase ? (
        <FamilyDrawer
          title={`${humanize(selectedCase.kind)} · ${labelOf(directory.studentLabels, selectedCase.student_id)}`}
          subtitle={
            <span className="flex flex-wrap items-center gap-2 pt-1">
              <StatusPill tone={severityTone(selectedCase.severity)}>{selectedCase.severity}</StatusPill>
              <StatusPill tone={selectedCase.protective_hold ? "bad" : "neutral"}>
                {selectedCase.protective_hold ? "Protective hold ON" : "No hold"}
              </StatusPill>
              <StatusPill tone={selectedCase.status === "resolved" ? "ok" : "warn"}>
                {humanize(selectedCase.status)}
              </StatusPill>
            </span>
          }
          onClose={() => setSelectedCase(null)}
        >
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-sm text-slate-700">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Summary</div>
            <p className="mt-1.5 leading-relaxed">{selectedCase.summary}</p>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Add case note</div>
            <textarea
              rows={2}
              value={caseNote}
              onChange={(e) => setCaseNote(e.target.value)}
              placeholder="Document meeting, phone call, or verification step…"
              className={m4Input}
            />
            <button
              type="button"
              disabled={submitting || caseNote.trim().length < 2}
              onClick={() => void handleCaseAction("note")}
              className={m4BtnGhost}
            >
              Add note
            </button>
          </div>

          {selectedCase.status !== "resolved" ? (
            <>
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-4 space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-amber-900">Protective hold</div>
                <input
                  value={holdReason}
                  onChange={(e) => setHoldReason(e.target.value)}
                  placeholder="Reason for changing protective hold…"
                  className={m4Input}
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={submitting || holdReason.trim().length < 3}
                    onClick={() => void handleCaseAction(selectedCase.protective_hold ? "hold_off" : "hold_on")}
                    className={selectedCase.protective_hold ? m4BtnGhost : m4BtnDanger}
                  >
                    <ShieldOff className="h-4 w-4" />
                    {selectedCase.protective_hold ? "Lift protective hold" : "Enable protective hold"}
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-rose-200/80 bg-rose-50/40 p-4 space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-rose-800">Escalate case</div>
                <input
                  value={escalateNote}
                  onChange={(e) => setEscalateNote(e.target.value)}
                  placeholder="Escalation details for safeguarding team…"
                  className={m4Input}
                />
                <button
                  type="button"
                  disabled={submitting || escalateNote.trim().length < 2}
                  onClick={() => void handleCaseAction("escalate")}
                  className={m4BtnGold}
                >
                  Escalate case
                </button>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Resolve case</div>
                <FamilyField label="Link outcome">
                  <select
                    value={resolveOutcome}
                    onChange={(e) => setResolveOutcome(e.target.value as "restore_link" | "revoke_link" | "no_change")}
                    className={m4Input}
                  >
                    <option value="no_change">No change to link</option>
                    <option value="restore_link">Restore guardian link</option>
                    <option value="revoke_link">Revoke guardian link</option>
                  </select>
                </FamilyField>
                <FamilyField label="Resolution summary (min 5 characters)">
                  <textarea
                    rows={2}
                    value={resolveText}
                    onChange={(e) => setResolveText(e.target.value)}
                    placeholder="Record final determination…"
                    className={m4Input}
                  />
                </FamilyField>
                <button
                  type="button"
                  disabled={submitting || resolveText.trim().length < 5}
                  onClick={() => void handleCaseAction("resolve")}
                  className={m4BtnPrimary}
                >
                  Resolve case
                </button>
              </div>
            </>
          ) : null}
        </FamilyDrawer>
      ) : null}
    </div>
  );
}
