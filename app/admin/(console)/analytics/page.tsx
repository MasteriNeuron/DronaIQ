import { requireAdmin } from "@/lib/admin/server";
import { DashboardMisClient } from "./_components/DashboardMisClient";

export default async function AnalyticsDashboardPage() {
  await requireAdmin("/admin/analytics");
  return <DashboardMisClient />;
}
