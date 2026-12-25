import React from "react";
import { requireAdmin } from "@/lib/admin/server";
import { PosConsole } from "./PosConsole";

export default async function CafeteriaPosPage() {
  await requireAdmin("/admin/cafeteria/pos");
  return <PosConsole />;
}
