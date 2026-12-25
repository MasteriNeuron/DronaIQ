import React from "react";
import { requireAdmin } from "@/lib/admin/server";
import { MenusConsole } from "./MenusConsole";

export default async function CafeteriaMenusPage() {
  await requireAdmin("/admin/cafeteria/menus");
  return <MenusConsole />;
}
