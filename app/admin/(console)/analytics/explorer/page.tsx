import { requireAdmin } from "@/lib/admin/server";
import { ExplorerClient } from "../_components/ExplorerClient";

export default async function AnalyticsExplorerPage() {
  await requireAdmin("/admin/analytics/explorer");
  return <ExplorerClient />;
}
