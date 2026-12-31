"use client";
import { api, loadBudgetLines } from "./api";
import { useResource } from "./kit";
import type { Item, Location, Vendor } from "./types";

/** Lists the pickers need. Loaded once per screen. */
export const useItems = () => useResource((signal) => api.inventory.items({}, { signal }), []);
export const useLocations = () => useResource((signal) => api.inventory.locations({ signal }), []);
export const useVendors = () => useResource((signal) => api.procurement.vendors({ signal }), []);

export const itemOptions = (items: readonly Item[] | undefined, activeOnly = true) =>
  (items ?? []).filter((i) => !activeOnly || i.is_active).map((i) => ({ value: i.id, label: `${i.item_code} · ${i.name}` }));
export const locationOptions = (locs: readonly Location[] | undefined, activeOnly = true) =>
  (locs ?? []).filter((l) => !activeOnly || l.is_active).map((l) => ({ value: l.id, label: `${l.code} · ${l.name}${l.is_default ? " (default)" : ""}` }));
export const vendorOptions = (v: readonly Vendor[] | undefined, approvedOnly = false) =>
  (v ?? []).filter((x) => x.status === "active" && (!approvedOnly || x.is_approved)).map((x) => ({ value: x.id, label: `${x.vendor_code} · ${x.name}${x.is_approved ? "" : " (not approved)"}` }));
export const useBudgetLines = () => useResource((signal) => loadBudgetLines(signal), []);
