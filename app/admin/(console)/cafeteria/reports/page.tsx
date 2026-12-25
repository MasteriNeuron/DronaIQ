import React from "react";
import { requireAdmin } from "@/lib/admin/server";
import { ReportsAuditConsole } from "./ReportsAuditConsole";

export default async function CafeteriaReportsPage() {
  await requireAdmin("/admin/cafeteria/reports");
  return <ReportsAuditConsole />;
}
