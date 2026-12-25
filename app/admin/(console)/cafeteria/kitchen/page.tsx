import React from "react";
import { requireAdmin } from "@/lib/admin/server";
import { KitchenConsole } from "./KitchenConsole";

export default async function CafeteriaKitchenPage() {
  await requireAdmin("/admin/cafeteria/kitchen");
  return <KitchenConsole />;
}
