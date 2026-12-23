"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  cafeteriaApi,
  daysAgoIstDate,
  mapCafeteriaError,
  todayIstDate,
  type CafeteriaFacility,
  type CafeteriaProduction,
  type CafeteriaRecipe,
  type RecipeScaleLine,
} from "../_lib/api";
import {
  BoundaryDisclosure,
  EmptyState,
  ErrorBanner,
  FacilitySelector,
  LoadingBlock,
  PageHeader,
  Panel,
  StatusBadge,
} from "../_components/CafeteriaUI";

export function InventoryCoordinationConsole() {
  const [facilities, setFacilities] = useState<CafeteriaFacility[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [recipes, setRecipes] = useState<CafeteriaRecipe[]>([]);
  const [productions, setProductions] = useState<CafeteriaProduction[]>([]);
  const [selectedRecipeId, setSelectedRecipeId] = useState("");
  const [targetServings, setTargetServings] = useState("100");
  const [scaleLines, setScaleLines] = useState<RecipeScaleLine[]>([]);
  const [consumptionReport, setConsumptionReport] = useState<Record<string, unknown> | null>(null);
  const [marginReport, setMarginReport] = useState<Record<string, unknown> | null>(null);
  const [fromDate, setFromDate] = useState(daysAgoIstDate(14));
  const [toDate, setToDate] = useState(todayIstDate());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async (facId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const facRes = await cafeteriaApi.listFacilities();
      const list = facRes.facilities ?? [];
      setFacilities(list);
      const targetId = facId || selectedId || list[0]?.id || "";
      if (targetId && targetId !== selectedId) setSelectedId(targetId);

      if (targetId) {
        const [recRes, prodRes, consRes, margRes] = await Promise.all([
          cafeteriaApi.listRecipes(targetId),
          cafeteriaApi.listProductions({ facility_id: targetId, from: fromDate, to: toDate }),
          cafeteriaApi.getReport("ingredient_consumption", { facility_id: targetId, from: fromDate, to: toDate }).catch(() => null),
          cafeteriaApi.getReport("food_cost_margin", { facility_id: targetId, from: fromDate, to: toDate }).catch(() => null),
        ]);
        const rList = recRes.recipes ?? [];
        setRecipes(rList);
        if (!selectedRecipeId && rList[0]) setSelectedRecipeId(rList[0].id);
        setProductions(prodRes.productions ?? []);
        setConsumptionReport(consRes);
        setMarginReport(margRes);
      }
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setLoading(false);
    }
  }, [selectedId, fromDate, toDate, selectedRecipeId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadData(selectedId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedId, fromDate, toDate, loadData]);

  const handleCheckRequirements = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecipeId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await cafeteriaApi.scaleRecipe(selectedRecipeId, Number(targetServings || "1"));
      setScaleLines(res.lines ?? []);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="M17 Store & Kitchen Coordination"
        title="Inventory Requirements, Consumption & Food Cost"
        subtitle="Check live M17 short-stock gaps before cooking, track production issue references (caf:prod:<id>), and review ingredient consumption and food cost margins."
        actions={
          <>
            <FacilitySelector facilities={facilities} selectedId={selectedId} onChange={setSelectedId} />
            <input className="caf-input" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            <input className="caf-input" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </>
        }
      />

      <BoundaryDisclosure
        title="M17 Sole Stock Writer Disclosure"
        text="M17 Inventory is the sole stock writer (via inventory_record_movement_at). M32 never mutates stock balances directly, and M17 does not track food categories, gram units, lot/batch numbers, or expiry dates."
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      {loading ? (
        <Panel title="Loading inventory coordination">
          <LoadingBlock />
        </Panel>
      ) : (
        <>
          <Panel title="Pre-Production M17 Short-Stock Check" subtitle="Scale any facility recipe to verify M17 availability before starting a batch.">
            <form className="caf-form-grid mb-4" onSubmit={handleCheckRequirements}>
              <div className="caf-field">
                <label className="caf-label">Recipe</label>
                <select className="caf-select" value={selectedRecipeId} onChange={(e) => setSelectedRecipeId(e.target.value)} required>
                  <option value="">Select recipe</option>
                  {recipes.map((r) => (
                    <option key={r.id} value={r.id}>{r.name} ({r.code})</option>
                  ))}
                </select>
              </div>
              <div className="caf-field">
                <label className="caf-label">Target Servings</label>
                <input className="caf-input caf-num" type="number" min={1} value={targetServings} onChange={(e) => setTargetServings(e.target.value)} required />
              </div>
              <div className="flex items-end">
                <button type="submit" className="caf-btn caf-btn-gold w-full" disabled={busy || !selectedRecipeId}>
                  Check M17 Stock
                </button>
              </div>
            </form>

            {scaleLines.length === 0 ? (
              <EmptyState title="No requirement check run yet" description="Select a recipe and target servings to inspect required vs. available M17 quantities." />
            ) : (
              <div className="caf-table-wrap">
                <table className="caf-table">
                  <thead>
                    <tr>
                      <th>Ingredient</th>
                      <th>M17 Item ID</th>
                      <th>Required Qty</th>
                      <th>M17 Available</th>
                      <th>Shortfall</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scaleLines.map((l, idx) => (
                      <tr key={idx}>
                        <td className="font-semibold">{l.ingredient_name}</td>
                        <td className="font-mono text-xs">{l.inventory_item_id ?? "Not linked"}</td>
                        <td className="caf-num">{l.required_qty} {l.unit}</td>
                        <td className="caf-num">{l.available_qty ?? "—"}</td>
                        <td className="caf-num font-bold text-[#b91c1c]">{l.short_qty && l.short_qty > 0 ? l.short_qty : "0"}</td>
                        <td><StatusBadge status={l.short_qty && l.short_qty > 0 ? "sold_out" : "available"} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel title="Production M17 Issue References" subtitle="Each started batch issues ingredients under reference caf:prod:<production_id>.">
            {productions.length === 0 ? (
              <EmptyState title="No productions in range" description="Started production batches and their M17 movement references appear here." />
            ) : (
              <div className="caf-table-wrap">
                <table className="caf-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Item</th>
                      <th>M17 Movement Ref</th>
                      <th>Planned / Produced</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {productions.map((p) => (
                      <tr key={p.id}>
                        <td className="caf-num">{p.prod_date}</td>
                        <td className="font-semibold">{p.item_name ?? p.item_id}</td>
                        <td className="font-mono text-xs">{p.inventory_ref ?? `caf:prod:${p.id}`}</td>
                        <td className="caf-num">{p.planned_servings} / {p.produced_servings ?? "—"}</td>
                        <td><StatusBadge status={p.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <div className="caf-grid-2">
            <Panel title="Ingredient Consumption Report" subtitle={`${fromDate} to ${toDate}`}>
              <pre className="text-xs font-mono whitespace-pre-wrap break-all bg-[#FAFBFD] p-3 rounded-lg border border-[#10243D]/12 m-0">
                {consumptionReport ? JSON.stringify(consumptionReport, null, 2) : "No consumption data returned."}
              </pre>
            </Panel>
            <Panel title="Food Cost & Margin Report" subtitle={`${fromDate} to ${toDate}`}>
              <pre className="text-xs font-mono whitespace-pre-wrap break-all bg-[#FAFBFD] p-3 rounded-lg border border-[#10243D]/12 m-0">
                {marginReport ? JSON.stringify(marginReport, null, 2) : "No food cost margin data returned."}
              </pre>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
