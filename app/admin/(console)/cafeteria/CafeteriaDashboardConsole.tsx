"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  cafeteriaApi,
  formatPaise,
  mapCafeteriaError,
  todayIstDate,
  type CafeteriaCapability,
  type CafeteriaFacility,
} from "./_lib/api";
import {
  BoundaryDisclosure,
  EmptyState,
  ErrorBanner,
  FacilitySelector,
  LoadingBlock,
  MetricCard,
  PageHeader,
  Panel,
  StatusBadge,
} from "./_components/CafeteriaUI";

function numFrom(obj: Record<string, unknown> | null | undefined, ...keys: string[]): number {
  if (!obj) return 0;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  }
  return 0;
}

export function CafeteriaDashboardConsole() {
  const [facilities, setFacilities] = useState<CafeteriaFacility[]>([]);
  const [selectedFacilityId, setSelectedFacilityId] = useState<string>("");
  const [capabilities, setCapabilities] = useState<CafeteriaCapability[]>([]);
  const [dashboard, setDashboard] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadFacilitiesAndDashboard = useCallback(async (facilityId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const facRes = await cafeteriaApi.listFacilities();
      const facList = facRes.facilities ?? [];
      setFacilities(facList);
      if (facList.length === 0) {
        // Nothing is set up yet: the dashboard has no facility to read, so show the empty state, not an error.
        setCapabilities(facRes.my_capabilities ?? []);
        setDashboard(null);
        return;
      }
      const dashRes = await cafeteriaApi.getDashboard(facilityId || undefined);
      const caps =
        (dashRes.my_capabilities as CafeteriaCapability[] | undefined) ??
        facRes.my_capabilities ??
        [];
      setCapabilities(caps);
      setDashboard(dashRes);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadFacilitiesAndDashboard(selectedFacilityId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [selectedFacilityId, loadFacilitiesAndDashboard]);

  const todayObj = (dashboard?.today as Record<string, unknown> | undefined) ?? dashboard;
  const salesPaise = numFrom(todayObj, "sales_paise", "paid_sales_paise", "net_sales_paise");
  const ordersCount = numFrom(todayObj, "orders_count", "paid_orders", "order_count");
  const mealsIssued = numFrom(todayObj, "meals_issued", "issues_count", "entitlement_issues");
  const openShifts = numFrom(todayObj, "open_shifts", "active_shifts");
  const pendingRefunds = numFrom(todayObj, "pending_refunds", "requested_refunds");
  const wasteQty = numFrom(todayObj, "waste_qty", "wasted_servings");
  const openChargesPaise = numFrom(todayObj, "open_charges_paise", "unsettled_charges_paise");
  const productionsCount = numFrom(todayObj, "productions_today", "active_productions");

  const activeAlerts = Array.isArray(dashboard?.alerts)
    ? (dashboard.alerts as Array<Record<string, unknown>>)
    : [];
  const facilitySummaries = Array.isArray(dashboard?.facilities)
    ? (dashboard.facilities as Array<Record<string, unknown>>)
    : [];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow={`Operational Command · IST ${todayIstDate()}`}
        title="Cafeteria, Mess & POS Dashboard"
        subtitle="Live operational overview across school cafeterias, hostel messes, snack counters, kitchen production, meal entitlements, and point-of-sale shifts."
        actions={
          <>
            <FacilitySelector
              facilities={facilities}
              selectedId={selectedFacilityId}
              onChange={setSelectedFacilityId}
              includeAll
            />
            <button
              type="button"
              className="caf-btn caf-btn-gold"
              onClick={() => void loadFacilitiesAndDashboard(selectedFacilityId)}
              disabled={loading}
            >
              Refresh
            </button>
          </>
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      {loading ? (
        <Panel title="Loading live dashboard">
          <LoadingBlock label="Fetching facility KPIs, shifts, and meal issuance totals..." />
        </Panel>
      ) : (
        <>
          <section className="caf-kpi-grid" aria-label="Today's key cafeteria metrics">
            <MetricCard
              label="Today's POS Sales"
              value={formatPaise(salesPaise)}
              hint={`${ordersCount} completed orders`}
              tone="gold"
            />
            <MetricCard
              label="Meals Issued Today"
              value={mealsIssued}
              hint="Entitlement & exception servings"
              tone="success"
            />
            <MetricCard
              label="Open Cashier Shifts"
              value={openShifts}
              hint="Active POS drawer sessions"
            />
            <MetricCard
              label="Pending Refund Approvals"
              value={pendingRefunds}
              hint="Awaiting third-person decision"
              tone={pendingRefunds > 0 ? "warning" : "default"}
            />
            <MetricCard
              label="Kitchen Productions"
              value={productionsCount}
              hint={`Waste logged: ${wasteQty} units`}
            />
            <MetricCard
              label="Open Student Charges"
              value={formatPaise(openChargesPaise)}
              hint="Receivables pending M11 settlement"
              tone={openChargesPaise > 0 ? "warning" : "default"}
            />
          </section>

          <div className="caf-grid-2">
            <Panel
              title="Quick Operational Workspaces"
              subtitle="Jump directly into high-frequency cafeteria, mess, and cashier workflows."
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  {
                    href: "/admin/cafeteria/pos",
                    title: "POS & Cashier Terminal",
                    desc: "Open shifts, ring up items, record cash / unverified UPI / student charge, print receipts.",
                  },
                  {
                    href: "/admin/cafeteria/issuance",
                    title: "Meal Issuance & Hostel Mess",
                    desc: "Live eligibility checks, entitlement issuance, and M31 hostel mess roster.",
                  },
                  {
                    href: "/admin/cafeteria/kitchen",
                    title: "Recipes & Kitchen Production",
                    desc: "Scale recipes against M17 stock, run batch lifecycles, log leftovers and waste.",
                  },
                  {
                    href: "/admin/cafeteria/orders",
                    title: "Orders, Refunds & Shifts",
                    desc: "Multi-person refund approvals, manager voids, shift variance review, M11 charge settlement.",
                  },
                  {
                    href: "/admin/cafeteria/menus",
                    title: "Catalogue & Daily Menus",
                    desc: "Manage food items, approve prices, schedule windows, toggle sold-out items.",
                  },
                  {
                    href: "/admin/cafeteria/reports",
                    title: "12 Reports & Audit Trail",
                    desc: "Sales, food cost margin, hostel mess, waste, and formula-safe CSV exports.",
                  },
                ].map((card) => (
                  <Link
                    key={card.href}
                    href={card.href}
                    className="block p-3.5 rounded-xl border border-[#10243D]/12 bg-white hover:border-[#D2A64A] transition-colors no-underline"
                  >
                    <div className="caf-heading text-sm font-bold text-[#10243D]">{card.title}</div>
                    <p className="text-xs text-[#52647C] mt-1 mb-0">{card.desc}</p>
                  </Link>
                ))}
              </div>
            </Panel>

            <Panel
              title="Your Active Capabilities & Alerts"
              subtitle="Derived directly from server-side M27 roles, M28 campus scope, and cafeteria duty assignments."
            >
              <div className="flex flex-wrap gap-1.5 mb-4">
                {capabilities.length === 0 ? (
                  <span className="text-xs text-[#52647C]">No capabilities reported for current scope.</span>
                ) : (
                  capabilities.map((cap) => (
                    <span key={cap} className="caf-badge caf-badge-gold">
                      {cap}
                    </span>
                  ))
                )}
              </div>

              {activeAlerts.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {activeAlerts.map((alert, idx) => (
                    <div key={idx} className="caf-alert caf-alert-warning">
                      <div>
                        <strong>{String(alert.kind ?? alert.title ?? "Operational Alert")}:</strong>{" "}
                        {String(alert.message ?? alert.detail ?? JSON.stringify(alert))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="No active operational alerts"
                  description="Closures, expiring compliance documents, and pending approvals will surface here when flagged by the backend."
                />
              )}
            </Panel>
          </div>

          <Panel
            title="Accessible Facilities"
            subtitle="Configured cafeterias, messes, and snack counters in your current campus scope."
            actions={
              <Link href="/admin/cafeteria/setup" className="caf-btn caf-btn-sm caf-btn-primary no-underline">
                Manage Setup
              </Link>
            }
          >
            {facilities.length === 0 && facilitySummaries.length === 0 ? (
              <EmptyState
                title="No cafeteria facilities configured"
                description="Create your first cafeteria, mess, or snack counter in Cafeteria Setup to begin operations."
                action={
                  <Link href="/admin/cafeteria/setup" className="caf-btn caf-btn-primary no-underline">
                    Open Cafeteria Setup
                  </Link>
                }
              />
            ) : (
              <div className="caf-table-wrap">
                <table className="caf-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Facility Name</th>
                      <th>Kind</th>
                      <th>Status</th>
                      <th>Max Cashier Discount</th>
                      <th>Student Charge</th>
                      <th>Version</th>
                    </tr>
                  </thead>
                  <tbody>
                    {facilities.map((f) => (
                      <tr key={f.id}>
                        <td className="font-mono text-xs">{f.code}</td>
                        <td className="font-semibold text-[#10243D]">{f.name}</td>
                        <td>
                          <StatusBadge status={f.kind} />
                        </td>
                        <td>
                          <StatusBadge status={f.status} />
                        </td>
                        <td className="caf-num">
                          {typeof f.settings?.max_cashier_discount_bps === "number"
                            ? `${(f.settings.max_cashier_discount_bps / 100).toFixed(2)}%`
                            : "Default"}
                        </td>
                        <td>{f.settings?.allow_student_charge ? "Allowed" : "Disabled"}</td>
                        <td className="caf-num">v{f.version}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <BoundaryDisclosure
            title="Operational & Integration Boundaries"
            text="POS payments do not connect to a payment gateway (UPI references are unverified manual entries; student charges are receivables settled manually against M11 invoices). M12 accounting remains not_posted. M17 is the sole inventory stock writer (no food category, gram unit, batch, or expiry tracking). M22 medical data is never read."
          />
        </>
      )}
    </div>
  );
}
