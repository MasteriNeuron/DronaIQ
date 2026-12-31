"use client";

import { Suspense, type ReactNode } from "react";
import { ModuleFrame } from "./ModuleFrame";
import type { Area } from "./nav";
import type { Caps } from "./types";
import { InventoryDashboard } from "./screens/InventoryDashboard";
import { ItemsScreen } from "./screens/ItemsScreen";
import { StockScreen } from "./screens/StockScreen";
import { MovementsScreen } from "./screens/MovementsScreen";
import { AuditsScreen } from "./screens/AuditsScreen";
import { AdjustmentsScreen } from "./screens/AdjustmentsScreen";
import { ReportsScreen } from "./screens/ReportsScreen";
import { ProcurementDashboard } from "./screens/ProcurementDashboard";
import { VendorsScreen } from "./screens/VendorsScreen";
import { IndentsScreen } from "./screens/IndentsScreen";
import { QuotationsScreen } from "./screens/QuotationsScreen";
import { OrdersScreen } from "./screens/OrdersScreen";
import { ReceiptsScreen } from "./screens/ReceiptsScreen";
import { InvoicesScreen } from "./screens/InvoicesScreen";
import { AssetRegisterScreen, CapitalizeScreen } from "./screens/AssetsScreen";

function pick(area: Area, slug: string, caps: Caps): ReactNode {
  if (area === "inventory") {
    switch (slug) {
      case "": return <InventoryDashboard caps={caps} />;
      case "items": return <ItemsScreen caps={caps} />;
      case "stock": return <StockScreen caps={caps} />;
      case "movements": return <MovementsScreen caps={caps} />;
      case "audits": return <AuditsScreen caps={caps} />;
      case "adjustments": return <AdjustmentsScreen caps={caps} />;
      case "reports": return <ReportsScreen caps={caps} />;
    }
  } else if (area === "procurement") {
    switch (slug) {
      case "": return <ProcurementDashboard />;
      case "vendors": return <VendorsScreen caps={caps} />;
      case "indents": return <IndentsScreen caps={caps} />;
      case "quotations": return <QuotationsScreen caps={caps} />;
      case "orders": return <OrdersScreen caps={caps} />;
      case "receipts": return <ReceiptsScreen caps={caps} />;
      case "invoices": return <InvoicesScreen caps={caps} />;
    }
  } else {
    switch (slug) {
      case "": return <AssetRegisterScreen caps={caps} />;
      case "capitalize": return <CapitalizeScreen caps={caps} />;
    }
  }
  return null;
}

/** One client entry point per area: the section tabs plus the screen for the current section. */
export function ModuleScreen({ area, slug, caps }: { area: Area; slug: string; caps: Caps }) {
  return (
    <ModuleFrame area={area} current={slug}>
      <Suspense fallback={<p className="text-sm text-[#64748B]" role="status">Loading…</p>}>{pick(area, slug, caps)}</Suspense>
    </ModuleFrame>
  );
}
