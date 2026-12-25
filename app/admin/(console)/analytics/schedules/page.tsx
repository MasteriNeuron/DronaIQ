import { requireAdmin } from "@/lib/admin/server";
import { SchedulesClient } from "../_components/SchedulesClient";

export default async function AnalyticsSchedulesPage() {
  await requireAdmin("/admin/analytics/schedules");
  return <SchedulesClient />;
}
