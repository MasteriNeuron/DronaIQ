import { requireAdmin } from "@/lib/admin/server";
import { SavedReportsClient } from "../_components/SavedReportsClient";

export default async function AnalyticsSavedPage() {
  await requireAdmin("/admin/analytics/saved");
  return <SavedReportsClient />;
}
