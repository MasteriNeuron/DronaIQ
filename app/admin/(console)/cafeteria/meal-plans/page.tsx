import React from "react";
import { requireAdmin } from "@/lib/admin/server";
import { MealPlansConsole } from "./MealPlansConsole";

export default async function CafeteriaMealPlansPage() {
  await requireAdmin("/admin/cafeteria/meal-plans");
  return <MealPlansConsole />;
}
