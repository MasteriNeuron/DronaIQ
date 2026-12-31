import React from "react";
import { requireAdmin } from "@/lib/admin/server";
import { OrdersReconciliationConsole } from "./OrdersReconciliationConsole";

export default async function CafeteriaOrdersPage() {
  await requireAdmin("/admin/cafeteria/orders");
  return <OrdersReconciliationConsole />;
}
