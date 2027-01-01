"use client";

import { RecordSelect } from "@/components/admin/RecordSelect";
import React, { useCallback, useEffect, useState } from "react";
import {
  cafeteriaApi,
  daysAgoIstDate,
  hasCapability,
  makeIdempotencyKey,
  mapCafeteriaError,
  todayIstDate,
  type CafeteriaCapability,
  type CafeteriaFacility,
  type CafeteriaItem,
  type CafeteriaProduction,
  type CafeteriaRecipe,
  type RecipeScaleLine,
  type RecipeUnit,
} from "../_lib/api";
import {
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
import { lowerCode } from "../_lib/codes";

type KitchenTab = "productions" | "recipes" | "waste";

export function KitchenConsole() {
  const [tab, setTab] = useState<KitchenTab>("productions");
  const [facilities, setFacilities] = useState<CafeteriaFacility[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [facilityDetail, setFacilityDetail] = useState<CafeteriaFacility | null>(null);
  const [caps, setCaps] = useState<CafeteriaCapability[]>([]);
  const [items, setItems] = useState<CafeteriaItem[]>([]);
  const [recipes, setRecipes] = useState<CafeteriaRecipe[]>([]);
  const [productions, setProductions] = useState<CafeteriaProduction[]>([]);
  const [fromDate, setFromDate] = useState(daysAgoIstDate(3));
  const [toDate, setToDate] = useState(todayIstDate());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Plan production form
  const [prodItemId, setProdItemId] = useState("");
  const [prodWindowId, setProdWindowId] = useState("");
  const [prodDate, setProdDate] = useState(todayIstDate());
  const [prodPlanned, setProdPlanned] = useState("100");
  const [prodNotes, setProdNotes] = useState("");

  // Close production modal
  const [closingProd, setClosingProd] = useState<CafeteriaProduction | null>(null);
  const [servedQty, setServedQty] = useState("0");
  const [leftoverQty, setLeftoverQty] = useState("0");
  const [wastedQty, setWastedQty] = useState("0");
  const [wasteReason, setWasteReason] = useState("");
  const [returnItemId, setReturnItemId] = useState("");
  const [returnQty, setReturnQty] = useState("");

  // Recipe form
  const [recCode, setRecCode] = useState("");
  const [recName, setRecName] = useState("");
  const [recYield, setRecYield] = useState("50");
  const [ingName, setIngName] = useState("");
  const [ingInvId, setIngInvId] = useState("");
  const [ingQty, setIngQty] = useState("0.1");
  const [ingUnit, setIngUnit] = useState<RecipeUnit>("kg");
  const [recLines, setRecLines] = useState<
    Array<{ ingredient_name: string; inventory_item_id: string | null; qty_per_serving: number; unit: RecipeUnit }>
  >([]);

  // Recipe detail / scale modal
  const [scaleRecipeObj, setScaleRecipeObj] = useState<CafeteriaRecipe | null>(null);
  const [scaleServings, setScaleServings] = useState("100");
  const [scaleResult, setScaleResult] = useState<RecipeScaleLine[]>([]);

  // Standalone waste form
  const [wasteItemId, setWasteItemId] = useState("");
  const [wasteProdId, setWasteProdId] = useState("");
  const [wasteCount, setWasteCount] = useState("5");
  const [wasteStandaloneReason, setWasteStandaloneReason] = useState("");
  const [wasteNote, setWasteNote] = useState("");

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
        const [fDet, itemRes, recRes, prodRes] = await Promise.all([
          cafeteriaApi.getFacility(targetId),
          cafeteriaApi.listItems({ facility_id: targetId }),
          cafeteriaApi.listRecipes(targetId),
          cafeteriaApi.listProductions({ facility_id: targetId, from: fromDate, to: toDate }),
        ]);
        setFacilityDetail(fDet);
        setCaps(fDet.my_capabilities ?? facRes.my_capabilities ?? []);
        setItems(itemRes.items ?? []);
        setRecipes(recRes.recipes ?? []);
        setProductions(prodRes.productions ?? []);
      } else {
        setCaps(facRes.my_capabilities ?? []);
      }
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setLoading(false);
    }
  }, [selectedId, fromDate, toDate]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadData(selectedId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedId, fromDate, toDate, loadData]);

  const canKitchen = hasCapability(caps, "kitchen");

  const handlePlanProduction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !prodItemId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.planProduction(selectedId, {
        item_id: prodItemId,
        window_id: prodWindowId || null,
        prod_date: prodDate,
        planned_servings: Number(prodPlanned || "1"),
        notes: prodNotes.trim() || undefined,
      });
      setProdNotes("");
      setSuccess("Production batch planned.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleStartProduction = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.startProduction(id);
      setSuccess("Production started (in_preparation) and M17 stock issue requested.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAdvanceProduction = async (prod: CafeteriaProduction, to: "ready" | "serving") => {
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.advanceProduction(prod.id, {
        to,
        produced_servings: to === "ready" ? prod.planned_servings : undefined,
      });
      setSuccess(`Production advanced to ${to}.`);
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOpenClose = async (prod: CafeteriaProduction) => {
    setError(null);
    try {
      const full = await cafeteriaApi.getProduction(prod.id);
      setClosingProd(full);
      const produced = full.produced_servings ?? full.planned_servings;
      setServedQty(String(produced));
      setLeftoverQty("0");
      setWastedQty("0");
      setWasteReason("");
      setReturnItemId("");
      setReturnQty("");
    } catch (err) {
      setError(mapCafeteriaError(err));
    }
  };

  const handleCloseProduction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closingProd) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const returned =
        returnItemId.trim() && Number(returnQty) > 0
          ? [{ inventory_item_id: returnItemId.trim(), qty: Number(returnQty) }]
          : undefined;
      await cafeteriaApi.closeProduction(closingProd.id, {
        served_servings: Number(servedQty || "0"),
        leftover_servings: Number(leftoverQty || "0"),
        wasted_servings: Number(wastedQty || "0"),
        waste_reason: Number(wastedQty || "0") > 0 ? wasteReason.trim() : undefined,
        returned_ingredients: returned,
      });
      setClosingProd(null);
      setSuccess("Production batch closed and reconciled.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCancelProduction = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.cancelProduction(id, "Cancelled by kitchen operations");
      setSuccess("Production batch cancelled.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAddRecipeLine = () => {
    if (!ingName.trim() || Number(ingQty) <= 0) return;
    setRecLines((prev) => [
      ...prev,
      {
        ingredient_name: ingName.trim(),
        inventory_item_id: ingInvId.trim() || null,
        qty_per_serving: Number(ingQty),
        unit: ingUnit,
      },
    ]);
    setIngName("");
    setIngInvId("");
  };

  const handleSaveRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.saveRecipe({
        code: lowerCode(recCode),
        name: recName.trim(),
        facility_id: selectedId,
        yield_servings: Number(recYield || "1"),
        status: "active",
        lines: recLines,
      });
      setRecCode("");
      setRecName("");
      setRecLines([]);
      setSuccess("Recipe saved.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleInspectAndScale = async (recipe: CafeteriaRecipe) => {
    setError(null);
    try {
      const full = await cafeteriaApi.getRecipe(recipe.id);
      setScaleRecipeObj(full);
      const scaled = await cafeteriaApi.scaleRecipe(recipe.id, Number(scaleServings || "100"));
      setScaleResult(scaled.lines ?? []);
    } catch (err) {
      setError(mapCafeteriaError(err));
    }
  };

  const handleRunScale = async () => {
    if (!scaleRecipeObj) return;
    setBusy(true);
    setError(null);
    try {
      const scaled = await cafeteriaApi.scaleRecipe(scaleRecipeObj.id, Number(scaleServings || "1"));
      setScaleResult(scaled.lines ?? []);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRecordWaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.recordWaste(selectedId, {
        idempotency_key: makeIdempotencyKey("waste"),
        item_id: wasteItemId || null,
        production_id: wasteProdId || null,
        qty: Number(wasteCount || "1"),
        reason: wasteStandaloneReason.trim(),
        note: wasteNote.trim() || undefined,
      });
      setWasteStandaloneReason("");
      setWasteNote("");
      setSuccess("Standalone waste entry recorded.");
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const producedTarget = closingProd ? (closingProd.produced_servings ?? closingProd.planned_servings) : 0;
  const closeSum = Number(servedQty || "0") + Number(leftoverQty || "0") + Number(wastedQty || "0");

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Kitchen Operations & M17 Coordination"
        title="Recipes, Production Batches & Waste"
        subtitle="Author standardized recipes in M17 units, scale ingredient requirements before cooking, run batch lifecycles, and reconcile served, leftover, and wasted servings."
        actions={
          <FacilitySelector facilities={facilities} selectedId={selectedId} onChange={setSelectedId} />
        }
      />

      <BoundaryDisclosure
        title="M17 Inventory Unit & Stock Rule"
        text="Recipes only use M17 units (pcs, box, kg, liter, pack, set). Starting a batch requests an M17 stock issue (caf:prod:<id>). M17 is the sole stock writer and does not track food categories, gram units, batches, or expiry."
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="caf-tabbar">
        {(
          [
            ["productions", `Production Batches (${productions.length})`],
            ["recipes", `Recipes & Scaling (${recipes.length})`],
            ["waste", "Standalone Waste Log"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="caf-tab"
            data-active={tab === id ? "true" : "false"}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <Panel title="Loading kitchen data">
          <LoadingBlock />
        </Panel>
      ) : (
        <>
          {!canKitchen ? <CapabilityNotice required="kitchen" /> : null}

          {tab === "productions" ? (
            <>
              <Panel title="Plan Production Batch" subtitle="Create a planned batch before issuing ingredients from M17.">
                <form className="caf-form-grid" onSubmit={handlePlanProduction}>
                  <div className="caf-field">
                    <label className="caf-label">Food Item</label>
                    <select className="caf-select" value={prodItemId} onChange={(e) => setProdItemId(e.target.value)} required>
                      <option value="">Select item</option>
                      {items.map((i) => (
                        <option key={i.id} value={i.id}>{i.name} ({i.code})</option>
                      ))}
                    </select>
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Service Window</label>
                    <select className="caf-select" value={prodWindowId} onChange={(e) => setProdWindowId(e.target.value)}>
                      <option value="">Any window</option>
                      {(facilityDetail?.windows ?? []).map((w) => (
                        <option key={w.id} value={w.id}>{w.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Production Date</label>
                    <input className="caf-input" type="date" value={prodDate} onChange={(e) => setProdDate(e.target.value)} required />
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Planned Servings</label>
                    <input className="caf-input caf-num" type="number" min={1} value={prodPlanned} onChange={(e) => setProdPlanned(e.target.value)} required />
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Notes</label>
                    <input className="caf-input" placeholder="Batch prep note" value={prodNotes} onChange={(e) => setProdNotes(e.target.value)} />
                  </div>
                  <div className="flex items-end">
                    <button type="submit" className="caf-btn caf-btn-primary w-full" disabled={busy || !canKitchen || !selectedId}>
                      Plan Batch
                    </button>
                  </div>
                </form>
              </Panel>

              <Panel
                title="Production Schedule & Lifecycle"
                subtitle="planned → in_preparation (M17 issue) → ready → serving → closed / cancelled"
                actions={
                  <div className="flex items-center gap-2">
                    <input className="caf-input" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
                    <input className="caf-input" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
                  </div>
                }
              >
                {productions.length === 0 ? (
                  <EmptyState title="No production batches in range" description="Plan a batch above or widen the date range." />
                ) : (
                  <div className="caf-table-wrap">
                    <table className="caf-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Item</th>
                          <th>Planned / Produced</th>
                          <th>Served / Leftover / Wasted</th>
                          <th>Status</th>
                          <th>Lifecycle Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {productions.map((p) => (
                          <tr key={p.id}>
                            <td className="caf-num">{p.prod_date}</td>
                            <td className="font-semibold">{p.item_name ?? p.item_id}</td>
                            <td className="caf-num">
                              {p.planned_servings} / {p.produced_servings ?? "—"}
                            </td>
                            <td className="caf-num text-xs">
                              {p.served_servings ?? "—"} / {p.leftover_servings ?? "—"} / {p.wasted_servings ?? "—"}
                            </td>
                            <td><StatusBadge status={p.status} /></td>
                            <td>
                              <div className="flex flex-wrap gap-1.5">
                                {p.status === "planned" ? (
                                  <>
                                    <button type="button" className="caf-btn caf-btn-sm caf-btn-primary" disabled={busy || !canKitchen} onClick={() => void handleStartProduction(p.id)}>
                                      Start (Issue M17)
                                    </button>
                                    <button type="button" className="caf-btn caf-btn-sm caf-btn-danger" disabled={busy || !canKitchen} onClick={() => void handleCancelProduction(p.id)}>
                                      Cancel
                                    </button>
                                  </>
                                ) : null}
                                {p.status === "in_preparation" ? (
                                  <button type="button" className="caf-btn caf-btn-sm caf-btn-gold" disabled={busy || !canKitchen} onClick={() => void handleAdvanceProduction(p, "ready")}>
                                    Mark Ready
                                  </button>
                                ) : null}
                                {p.status === "ready" ? (
                                  <button type="button" className="caf-btn caf-btn-sm caf-btn-primary" disabled={busy || !canKitchen} onClick={() => void handleAdvanceProduction(p, "serving")}>
                                    Start Serving
                                  </button>
                                ) : null}
                                {p.status === "ready" || p.status === "serving" ? (
                                  <button type="button" className="caf-btn caf-btn-sm caf-btn-secondary" disabled={busy || !canKitchen} onClick={() => void handleOpenClose(p)}>
                                    Close &amp; Reconcile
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
              </Panel>
            </>
          ) : null}

          {tab === "recipes" ? (
            <div className="flex flex-col gap-4">
              <Panel title="Create Recipe with M17 Ingredient Lines" subtitle="Link inventory_item_id for automated M17 scaling & stock checks.">
                <form className="flex flex-col gap-3" onSubmit={handleSaveRecipe}>
                  <div className="caf-form-grid">
                    <div className="caf-field">
                      <label className="caf-label">Recipe Code</label>
                      <input className="caf-input" placeholder="rec_dal" value={recCode} onChange={(e) => setRecCode(e.target.value)} required />
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">Recipe Name</label>
                      <input className="caf-input" placeholder="Dal Tadka Standard" value={recName} onChange={(e) => setRecName(e.target.value)} required />
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">Standard Yield (Servings)</label>
                      <input className="caf-input caf-num" type="number" min={1} value={recYield} onChange={(e) => setRecYield(e.target.value)} required />
                    </div>
                  </div>

                  <div className="p-3 rounded-lg border border-[#10243D]/12 bg-[#FAFBFD] flex flex-col gap-2">
                    <div className="text-xs font-bold text-[#10243D]">Add Ingredient Line</div>
                    <div className="caf-form-grid">
                      <input className="caf-input" placeholder="Ingredient name (e.g. Toor Dal)" value={ingName} onChange={(e) => setIngName(e.target.value)} />
                      <RecordSelect kind="inventoryItem" className="caf-input font-mono" value={ingInvId} placeholder="Inventory Item (optional)" onChange={setIngInvId} />
                      <input className="caf-input caf-num" type="number" step="0.001" min="0.001" placeholder="Qty / serving" value={ingQty} onChange={(e) => setIngQty(e.target.value)} />
                      <select className="caf-select" value={ingUnit} onChange={(e) => setIngUnit(e.target.value as RecipeUnit)}>
                        <option value="kg">kg</option>
                        <option value="liter">liter</option>
                        <option value="pcs">pcs</option>
                        <option value="pack">pack</option>
                        <option value="box">box</option>
                        <option value="set">set</option>
                      </select>
                      <button type="button" className="caf-btn caf-btn-secondary" onClick={handleAddRecipeLine}>
                        Add Line
                      </button>
                    </div>
                    {recLines.length > 0 ? (
                      <ul className="text-xs text-[#10243D] m-0 pl-4">
                        {recLines.map((l, idx) => (
                          <li key={idx}>
                            {l.ingredient_name} — {l.qty_per_serving} {l.unit}/serving {l.inventory_item_id ? `(M17: ${l.inventory_item_id})` : "(unlinked)"}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>

                  <button type="submit" className="caf-btn caf-btn-primary self-start" disabled={busy || !canKitchen || !selectedId}>
                    Save Recipe
                  </button>
                </form>
              </Panel>

              <Panel title="Facility Recipes" subtitle="Click Scale & Stock Check to compute M17 ingredient requirements for any batch size.">
                <div className="caf-table-wrap">
                  <table className="caf-table">
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Recipe</th>
                        <th>Yield</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recipes.map((r) => (
                        <tr key={r.id}>
                          <td className="font-mono text-xs">{r.code}</td>
                          <td className="font-semibold">{r.name}</td>
                          <td className="caf-num">{r.yield_servings} servings</td>
                          <td><StatusBadge status={r.status} /></td>
                          <td>
                            <button type="button" className="caf-btn caf-btn-sm caf-btn-gold" onClick={() => void handleInspectAndScale(r)}>
                              Scale &amp; Check M17 Stock
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </div>
          ) : null}

          {tab === "waste" ? (
            <Panel title="Record Standalone Kitchen / Service Waste" subtitle="Log spoilage, trim waste, or unserved losses outside a production close.">
              <form className="flex flex-col gap-3" onSubmit={handleRecordWaste}>
                <div className="caf-form-grid">
                  <div className="caf-field">
                    <label className="caf-label">Food Item (optional)</label>
                    <select className="caf-select" value={wasteItemId} onChange={(e) => setWasteItemId(e.target.value)}>
                      <option value="">General / Unspecified</option>
                      {items.map((i) => (
                        <option key={i.id} value={i.id}>{i.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Production Batch (optional)</label>
                    <select className="caf-select" value={wasteProdId} onChange={(e) => setWasteProdId(e.target.value)}>
                      <option value="">None</option>
                      {productions.map((p) => (
                        <option key={p.id} value={p.id}>{p.prod_date} · {p.item_name ?? p.item_id}</option>
                      ))}
                    </select>
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Quantity Wasted</label>
                    <input className="caf-input caf-num" type="number" min={1} value={wasteCount} onChange={(e) => setWasteCount(e.target.value)} required />
                  </div>
                </div>
                <div className="caf-form-grid">
                  <div className="caf-field">
                    <label className="caf-label">Reason (min 3 chars)</label>
                    <input className="caf-input" placeholder="Over-preparation / temperature excursion" value={wasteStandaloneReason} onChange={(e) => setWasteStandaloneReason(e.target.value)} required minLength={3} />
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Note (optional)</label>
                    <input className="caf-input" value={wasteNote} onChange={(e) => setWasteNote(e.target.value)} />
                  </div>
                </div>
                <button type="submit" className="caf-btn caf-btn-danger self-start" disabled={busy || !canKitchen || !selectedId}>
                  Record Waste Entry
                </button>
              </form>
            </Panel>
          ) : null}
        </>
      )}

      <ModalShell open={Boolean(closingProd)} title="Close & Reconcile Production Batch" onClose={() => setClosingProd(null)}>
        <form className="flex flex-col gap-3" onSubmit={handleCloseProduction}>
          <p className="text-xs text-[#52647C] m-0">
            Produced target: <strong className="caf-num">{producedTarget}</strong> servings. Entered sum:{" "}
            <strong className="caf-num">{closeSum}</strong>{" "}
            {closeSum === producedTarget ? "(Balanced)" : "(Must equal produced servings)"}.
          </p>
          <div className="caf-form-grid">
            <div className="caf-field">
              <label className="caf-label">Served Servings</label>
              <input className="caf-input caf-num" type="number" min={0} value={servedQty} onChange={(e) => setServedQty(e.target.value)} required />
            </div>
            <div className="caf-field">
              <label className="caf-label">Leftover Servings</label>
              <input className="caf-input caf-num" type="number" min={0} value={leftoverQty} onChange={(e) => setLeftoverQty(e.target.value)} required />
            </div>
            <div className="caf-field">
              <label className="caf-label">Wasted Servings</label>
              <input className="caf-input caf-num" type="number" min={0} value={wastedQty} onChange={(e) => setWastedQty(e.target.value)} required />
            </div>
          </div>
          {Number(wastedQty || "0") > 0 ? (
            <div className="caf-field">
              <label className="caf-label">Waste Reason (required when wasted &gt; 0)</label>
              <input className="caf-input" value={wasteReason} onChange={(e) => setWasteReason(e.target.value)} required minLength={3} />
            </div>
          ) : null}
          <div className="caf-form-grid">
            <div className="caf-field">
              <label className="caf-label">Return to Store — Inventory (optional)</label>
              <RecordSelect kind="inventoryItem" className="caf-input font-mono" value={returnItemId} onChange={setReturnItemId} />
            </div>
            <div className="caf-field">
              <label className="caf-label">Return Qty (optional)</label>
              <input className="caf-input caf-num" type="number" step="0.01" min="0" value={returnQty} onChange={(e) => setReturnQty(e.target.value)} />
            </div>
          </div>
          <button
            type="submit"
            className="caf-btn caf-btn-primary self-start"
            disabled={busy || closeSum !== producedTarget}
          >
            Confirm Batch Close
          </button>
        </form>
      </ModalShell>

      <ModalShell open={Boolean(scaleRecipeObj)} title={`Recipe Scale — ${scaleRecipeObj?.name ?? ""}`} onClose={() => setScaleRecipeObj(null)}>
        <div className="flex flex-col gap-3">
          <div className="flex items-end gap-2">
            <div className="caf-field flex-1">
              <label className="caf-label">Target Servings</label>
              <input className="caf-input caf-num" type="number" min={1} value={scaleServings} onChange={(e) => setScaleServings(e.target.value)} />
            </div>
            <button type="button" className="caf-btn caf-btn-primary" disabled={busy} onClick={() => void handleRunScale()}>
              Recalculate
            </button>
          </div>
          <div className="caf-table-wrap">
            <table className="caf-table">
              <thead>
                <tr>
                  <th>Ingredient</th>
                  <th>Required</th>
                  <th>M17 Available</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {scaleResult.map((l, idx) => (
                  <tr key={idx}>
                    <td className="font-semibold">{l.ingredient_name}</td>
                    <td className="caf-num">{l.required_qty} {l.unit}</td>
                    <td className="caf-num">{l.available_qty ?? "Unlinked"}</td>
                    <td>
                      <StatusBadge
                        status={
                          l.short_qty && l.short_qty > 0
                            ? "sold_out"
                            : l.in_stock === false
                              ? "sold_out"
                              : "available"
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </ModalShell>
    </div>
  );
}
