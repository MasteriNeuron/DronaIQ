import React from "react";
import { requireAdmin } from "@/lib/admin/server";
import { IssuanceConsole } from "./IssuanceConsole";

export default async function CafeteriaIssuancePage() {
  await requireAdmin("/admin/cafeteria/issuance");
  return <IssuanceConsole />;
}
