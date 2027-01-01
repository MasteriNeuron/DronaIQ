"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  cafeteriaApi,
  formatPaise,
  hasCapability,
  mapCafeteriaError,
  parseRupeesToPaise,
  todayIstDate,
  type CafeteriaCapability,
  type CafeteriaCategory,
  type CafeteriaFacility,
  type CafeteriaItem,
  type CafeteriaMenuEntry,
  type DietKind,
  type ItemStatus,
  type MenuEntryStatus,
} from "../_lib/api";
import {
  AllergenNoticeBanner,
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

type MenusTab = "items" | "categories" | "schedule";

export function MenusConsole() {
  const [tab, setTab] = useState<MenusTab>("items");
  const [facilities, setFacilities] = useState<CafeteriaFacility[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [facilityDetail, setFacilityDetail] = useState<CafeteriaFacility | null>(null);
  const [caps, setCaps] = useState<CafeteriaCapability[]>([]);
  const [categories, setCategories] = useState<CafeteriaCategory[]>([]);
  const [items, setItems] = useState<CafeteriaItem[]>([]);
  const [allergenNotice, setAllergenNotice] = useState<string | null>(null);
  const [menuEntries, setMenuEntries] = useState<CafeteriaMenuEntry[]>([]);
  const [menuFrom, setMenuFrom] = useState(todayIstDate());
  const [menuTo, setMenuTo] = useState(todayIstDate());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Category form
  const [catCode, setCatCode] = useState("");
  const [catName, setCatName] = useState("");
  const [catOrder, setCatOrder] = useState("10");

  // Item form
  const [itemCode, setItemCode] = useState("");
  const [itemName, setItemName] = useState("");
  const [itemCategoryId, setItemCategoryId] = useState("");
  const [itemDiet, setItemDiet] = useState<DietKind>("veg");
  const [itemAllergens, setItemAllergens] = useState("");
  const [itemTaxPct, setItemTaxPct] = useState("5");
  const [itemTaxInclusive, setItemTaxInclusive] = useState(true);
  const [itemTaxLabel, setItemTaxLabel] = useState("GST 5%");

  // Variant modal
  const [variantItem, setVariantItem] = useState<CafeteriaItem | null>(null);
  const [varCode, setVarCode] = useState("REG");
  const [varLabel, setVarLabel] = useState("Regular");
  const [varPriceRupees, setVarPriceRupees] = useState("50.00");

  // Version history modal
  const [versionsItem, setVersionsItem] = useState<CafeteriaItem | null>(null);
  const [versions, setVersions] = useState<Array<Record<string, unknown>>>([]);

  // Menu assignment form
  const [menuWindowId, setMenuWindowId] = useState("");
  const [menuItemIds, setMenuItemIds] = useState<string[]>([]);
  const [menuPlannedQty, setMenuPlannedQty] = useState("");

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
        cafeteriaApi.listItems(targetId ? { facility_id: targetId } : undefined),
      ]);
      setCategories(catRes.categories ?? []);
      setItems(itemRes.items ?? []);
      if (itemRes.allergen_notice) setAllergenNotice(itemRes.allergen_notice);

      if (targetId) {
        const [fDet, mRes] = await Promise.all([
          cafeteriaApi.getFacility(targetId),
          cafeteriaApi.getMenu(targetId, { from: menuFrom, to: menuTo }),
        ]);
        setFacilityDetail(fDet);
        setCaps(fDet.my_capabilities ?? facRes.my_capabilities ?? []);
        setMenuEntries(mRes.entries ?? []);
        if (mRes.allergen_notice) setAllergenNotice(mRes.allergen_notice);
        if (!menuWindowId && fDet.windows && fDet.windows[0]) {
          setMenuWindowId(fDet.windows[0].id);
        }
      } else {
        setCaps(facRes.my_capabilities ?? []);
      }
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setLoading(false);
    }
  }, [selectedId, menuFrom, menuTo, menuWindowId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadData(selectedId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedId, menuFrom, menuTo, loadData]);

  const canMenu = hasCapability(caps, "menu");
  const canApprovePrice = hasCapability(caps, "approve");

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.saveCategory({
        code: lowerCode(catCode),
        name: catName.trim(),
        sort_order: Number(catOrder || "0"),
        status: "active",
      });
      setCatCode("");
      setCatName("");
      setSuccess("Category saved.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const allergens = itemAllergens
        .split(",")
        .map((a) => a.trim())
        .filter((a) => a.length >= 2);
      await cafeteriaApi.saveItem({
        code: itemCode.trim(),
        name: itemName.trim(),
        category_id: itemCategoryId || null,
        facility_id: selectedId || null,
        diet: itemDiet,
        allergens,
        tax_bps: Math.round(Number(itemTaxPct || "0") * 100),
        tax_inclusive: itemTaxInclusive,
        tax_label: itemTaxLabel.trim() || undefined,
      });
      setItemCode("");
      setItemName("");
      setItemAllergens("");
      setSuccess("Catalogue item saved.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!variantItem) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.saveVariant(variantItem.id, {
        code: lowerCode(varCode),
        label: varLabel.trim(),
        price_paise: parseRupeesToPaise(varPriceRupees),
        status: "active",
      });
      setSuccess(`Variant "${varLabel}" priced and saved.`);
      setVariantItem(null);
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleItemStatus = async (itemId: string, status: ItemStatus) => {
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.setItemStatus(itemId, { status, reason: `Status updated to ${status}` });
      setSuccess(`Item marked ${status}.`);
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOpenVersions = async (item: CafeteriaItem) => {
    setVersionsItem(item);
    setVersions([]);
    try {
      const res = await cafeteriaApi.getItemVersions(item.id);
      setVersions(res.versions ?? []);
    } catch (err) {
      setError(mapCafeteriaError(err));
    }
  };

  const handlePublishMenu = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !menuWindowId || menuItemIds.length === 0) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.setMenu(selectedId, {
        window_id: menuWindowId,
        from: menuFrom,
        to: menuTo,
        item_ids: menuItemIds,
        planned_qty: menuPlannedQty ? Number(menuPlannedQty) : null,
      });
      setMenuItemIds([]);
      setSuccess("Menu schedule published.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleMenuEntryStatus = async (entryId: string, status: MenuEntryStatus) => {
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.setMenuEntryStatus(entryId, status);
      setSuccess(`Menu entry marked ${status.replace("_", " ")}.`);
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Catalogue, Pricing & Daily Menus"
        title="Food Catalogue & Menu Scheduling"
        subtitle="Manage categories, food items, tax rules, approval-gated portion pricing, version history, and daily/weekly service menus."
        actions={
          <FacilitySelector facilities={facilities} selectedId={selectedId} onChange={setSelectedId} />
        }
      />

      <AllergenNoticeBanner notice={allergenNotice} />
      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="caf-tabbar">
        {(
          [
            ["items", `Food Items (${items.length})`],
            ["categories", `Categories (${categories.length})`],
            ["schedule", `Daily / Weekly Menu (${menuEntries.length})`],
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
        <Panel title="Loading catalogue">
          <LoadingBlock />
        </Panel>
      ) : (
        <>
          {!canMenu ? <CapabilityNotice required="menu" /> : null}

          {tab === "items" ? (
            <>
              <Panel title="Add Catalogue Item" subtitle="Allergens are unverified kitchen tags; tax in basis points (e.g. 5% = 500 bps).">
                <form className="flex flex-col gap-3" onSubmit={handleSaveItem}>
                  <div className="caf-form-grid">
                    <div className="caf-field">
                      <label className="caf-label">Code</label>
                      <input className="caf-input" placeholder="THALI-VEG" value={itemCode} onChange={(e) => setItemCode(e.target.value)} required />
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">Item Name</label>
                      <input className="caf-input" placeholder="North Indian Veg Thali" value={itemName} onChange={(e) => setItemName(e.target.value)} required />
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">Category</label>
                      <select className="caf-select" value={itemCategoryId} onChange={(e) => setItemCategoryId(e.target.value)} required>
                        <option value="">Choose a category</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">Diet</label>
                      <select className="caf-select" value={itemDiet} onChange={(e) => setItemDiet(e.target.value as DietKind)}>
                        <option value="veg">Veg</option>
                        <option value="non_veg">Non-Veg</option>
                        <option value="egg">Egg</option>
                        <option value="vegan">Vegan</option>
                        <option value="jain">Jain</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">Allergens (comma-separated)</label>
                      <input className="caf-input" placeholder="gluten, dairy, peanuts" value={itemAllergens} onChange={(e) => setItemAllergens(e.target.value)} />
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">Tax (%)</label>
                      <input className="caf-input caf-num" type="number" min="0" max="100" step="0.5" value={itemTaxPct} onChange={(e) => setItemTaxPct(e.target.value)} />
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">Tax Label</label>
                      <input className="caf-input" value={itemTaxLabel} onChange={(e) => setItemTaxLabel(e.target.value)} />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={itemTaxInclusive} onChange={(e) => setItemTaxInclusive(e.target.checked)} />
                    Tax-inclusive pricing
                  </label>
                  <button type="submit" className="caf-btn caf-btn-primary self-start" disabled={busy || !canMenu}>
                    Save Item
                  </button>
                </form>
              </Panel>

              <Panel title="Food Catalogue & Variants" subtitle="Price changes require approve capability and are version-tracked.">
                {items.length === 0 ? (
                  <EmptyState title="No items yet" description="Add your first food item above." />
                ) : (
                  <div className="caf-table-wrap">
                    <table className="caf-table">
                      <thead>
                        <tr>
                          <th>Code</th>
                          <th>Item &amp; Diet</th>
                          <th>Allergens</th>
                          <th>Tax</th>
                          <th>Variants / Prices</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((item) => (
                          <tr key={item.id}>
                            <td className="font-mono text-xs">{item.code}</td>
                            <td>
                              <div className="font-semibold text-[#10243D]">{item.name}</div>
                              <div className="text-xs text-[#52647C]">{item.diet} · v{item.version}</div>
                            </td>
                            <td className="text-xs">
                              {item.allergens && item.allergens.length > 0 ? item.allergens.join(", ") : "None declared"}
                            </td>
                            <td className="caf-num text-xs">
                              {(item.tax_bps / 100).toFixed(2)}% ({item.tax_inclusive ? "incl." : "excl."})
                            </td>
                            <td className="caf-num text-xs">
                              {(item.variants ?? []).length === 0
                                ? "No variants"
                                : (item.variants ?? []).map((v) => `${v.label}: ${formatPaise(v.price_paise)}`).join(" | ")}
                            </td>
                            <td><StatusBadge status={item.status} /></td>
                            <td>
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  className="caf-btn caf-btn-sm caf-btn-gold"
                                  disabled={!canApprovePrice}
                                  title={canApprovePrice ? "Add or update variant price" : "Requires approve capability"}
                                  onClick={() => setVariantItem(item)}
                                >
                                  Price / Variant
                                </button>
                                <button
                                  type="button"
                                  className="caf-btn caf-btn-sm caf-btn-secondary"
                                  onClick={() => void handleOpenVersions(item)}
                                >
                                  Versions
                                </button>
                                {item.status === "active" ? (
                                  <button
                                    type="button"
                                    className="caf-btn caf-btn-sm caf-btn-danger"
                                    disabled={busy || !canMenu}
                                    onClick={() => void handleItemStatus(item.id, "disabled")}
                                  >
                                    Disable
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="caf-btn caf-btn-sm caf-btn-secondary"
                                    disabled={busy || !canMenu}
                                    onClick={() => void handleItemStatus(item.id, "active")}
                                  >
                                    Activate
                                  </button>
                                )}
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

          {tab === "categories" ? (
            <Panel title="Menu Categories" subtitle="Organize items for POS tiles and daily menus.">
              <form className="caf-form-grid mb-4" onSubmit={handleSaveCategory}>
                <div className="caf-field">
                  <label className="caf-label">Code</label>
                  <input className="caf-input" value={catCode} onChange={(e) => setCatCode(e.target.value)} required />
                </div>
                <div className="caf-field">
                  <label className="caf-label">Category Name</label>
                  <input className="caf-input" value={catName} onChange={(e) => setCatName(e.target.value)} required />
                </div>
                <div className="caf-field">
                  <label className="caf-label">Sort Order</label>
                  <input className="caf-input caf-num" type="number" value={catOrder} onChange={(e) => setCatOrder(e.target.value)} />
                </div>
                <div className="flex items-end">
                  <button type="submit" className="caf-btn caf-btn-primary" disabled={busy || !canMenu}>
                    Save Category
                  </button>
                </div>
              </form>

              <div className="caf-table-wrap">
                <table className="caf-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Name</th>
                      <th>Sort Order</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((c) => (
                      <tr key={c.id}>
                        <td className="font-mono text-xs">{c.code}</td>
                        <td className="font-semibold">{c.name}</td>
                        <td className="caf-num">{c.sort_order}</td>
                        <td><StatusBadge status={c.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}

          {tab === "schedule" ? (
            <div className="flex flex-col gap-4">
              <Panel title="Publish Daily / Weekly Menu" subtitle="Assign active items to a facility service window across a date range.">
                <form className="flex flex-col gap-3" onSubmit={handlePublishMenu}>
                  <div className="caf-form-grid">
                    <div className="caf-field">
                      <label className="caf-label">Service Window</label>
                      <select className="caf-select" value={menuWindowId} onChange={(e) => setMenuWindowId(e.target.value)} required>
                        <option value="">Select window</option>
                        {(facilityDetail?.windows ?? []).map((w) => (
                          <option key={w.id} value={w.id}>{w.name} ({w.starts_at}–{w.ends_at})</option>
                        ))}
                      </select>
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">From Date</label>
                      <input className="caf-input" type="date" value={menuFrom} onChange={(e) => setMenuFrom(e.target.value)} required />
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">To Date</label>
                      <input className="caf-input" type="date" value={menuTo} onChange={(e) => setMenuTo(e.target.value)} required />
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">Planned Qty (optional)</label>
                      <input className="caf-input caf-num" type="number" min="0" value={menuPlannedQty} onChange={(e) => setMenuPlannedQty(e.target.value)} />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {items.filter((i) => i.status === "active").map((item) => {
                      const picked = menuItemIds.includes(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`caf-btn caf-btn-sm ${picked ? "caf-btn-primary" : "caf-btn-secondary"}`}
                          onClick={() =>
                            setMenuItemIds((prev) =>
                              picked ? prev.filter((x) => x !== item.id) : [...prev, item.id],
                            )
                          }
                        >
                          {item.name}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="submit"
                    className="caf-btn caf-btn-gold self-start"
                    disabled={busy || !canMenu || !menuWindowId || menuItemIds.length === 0}
                  >
                    Publish Menu ({menuItemIds.length} selected)
                  </button>
                </form>
              </Panel>

              <Panel title="Scheduled Menu Entries" subtitle={`Showing ${menuFrom} to ${menuTo}. Toggle sold-out live during service.`}>
                <div className="caf-table-wrap">
                  <table className="caf-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Window</th>
                        <th>Item</th>
                        <th>Planned Qty</th>
                        <th>Status</th>
                        <th>Quick Toggle</th>
                      </tr>
                    </thead>
                    <tbody>
                      {menuEntries.map((entry) => (
                        <tr key={entry.id}>
                          <td className="caf-num">{entry.menu_date}</td>
                          <td>{entry.window_name ?? entry.window_id}</td>
                          <td className="font-semibold">{entry.item_name ?? entry.item_id}</td>
                          <td className="caf-num">{entry.planned_qty ?? "—"}</td>
                          <td><StatusBadge status={entry.status} /></td>
                          <td>
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                className="caf-btn caf-btn-sm caf-btn-secondary"
                                disabled={busy || !canMenu || entry.status === "available"}
                                onClick={() => void handleMenuEntryStatus(entry.id, "available")}
                              >
                                Available
                              </button>
                              <button
                                type="button"
                                className="caf-btn caf-btn-sm caf-btn-danger"
                                disabled={busy || !canMenu || entry.status === "sold_out"}
                                onClick={() => void handleMenuEntryStatus(entry.id, "sold_out")}
                              >
                                Sold Out
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </div>
          ) : null}
        </>
      )}

      <ModalShell open={Boolean(variantItem)} title={`Save Portion / Price — ${variantItem?.name ?? ""}`} onClose={() => setVariantItem(null)}>
        <form className="flex flex-col gap-3" onSubmit={handleSaveVariant}>
          <div className="caf-form-grid">
            <div className="caf-field">
              <label className="caf-label">Variant Code</label>
              <input className="caf-input" value={varCode} onChange={(e) => setVarCode(e.target.value)} required />
            </div>
            <div className="caf-field">
              <label className="caf-label">Portion Label</label>
              <input className="caf-input" value={varLabel} onChange={(e) => setVarLabel(e.target.value)} required />
            </div>
            <div className="caf-field">
              <label className="caf-label">Price (INR ₹)</label>
              <input className="caf-input caf-num" value={varPriceRupees} onChange={(e) => setVarPriceRupees(e.target.value)} required />
            </div>
          </div>
          <p className="text-xs text-[#52647C] m-0">
            Stored as integer paise ({parseRupeesToPaise(varPriceRupees)} paise). Requires <code>approve</code> capability.
          </p>
          <button type="submit" className="caf-btn caf-btn-primary self-start" disabled={busy || !canApprovePrice}>
            Approve &amp; Save Price
          </button>
        </form>
      </ModalShell>

      <ModalShell open={Boolean(versionsItem)} title={`Version History — ${versionsItem?.name ?? ""}`} onClose={() => setVersionsItem(null)}>
        {versions.length === 0 ? (
          <EmptyState title="No version history entries" description="Changes to item details, tax, and prices will appear here." />
        ) : (
          <div className="flex flex-col gap-2">
            {versions.map((v, idx) => (
              <div key={idx} className="p-3 rounded-lg border border-[#10243D]/12 bg-[#FAFBFD] text-xs">
                <pre className="m-0 whitespace-pre-wrap break-all font-mono">{JSON.stringify(v, null, 2)}</pre>
              </div>
            ))}
          </div>
        )}
      </ModalShell>
    </div>
  );
}
