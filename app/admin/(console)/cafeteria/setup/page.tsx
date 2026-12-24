import React from "react";
import { requireAdmin } from "@/lib/admin/server";
import { SetupConsole } from "./SetupConsole";

export default async function CafeteriaSetupPage() {
  await requireAdmin("/admin/cafeteria/setup");
  return <SetupConsole />;
}
