import { requireAdmin } from "@/lib/admin/server";
import { RunsAuditClient } from "../_components/RunsAuditClient";

export default async function AnalyticsRunsPage() {
  await requireAdmin("/admin/analytics/runs");
  return <RunsAuditClient />;
}
