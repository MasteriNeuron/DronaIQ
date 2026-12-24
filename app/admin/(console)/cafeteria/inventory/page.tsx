import React from "react";
import { requireAdmin } from "@/lib/admin/server";
import { InventoryCoordinationConsole } from "./InventoryCoordinationConsole";

export default async function CafeteriaInventoryPage() {
  await requireAdmin("/admin/cafeteria/inventory");
  return <InventoryCoordinationConsole />;
}
