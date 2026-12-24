import React from "react";
import { requireAdmin } from "@/lib/admin/server";
import { CafeteriaDashboardConsole } from "./CafeteriaDashboardConsole";

export default async function CafeteriaDashboardPage() {
  await requireAdmin("/admin/cafeteria");
  return <CafeteriaDashboardConsole />;
}
