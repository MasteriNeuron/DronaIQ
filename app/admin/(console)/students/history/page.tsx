import { requireStudentModule } from "../_lib/access";
import { loadCampusStudentSnapshot, loadStudentAuditTrail } from "../_lib/audit";
import { HistoryCampusClient } from "../_components/HistoryCampusClient";

export const dynamic = "force-dynamic";

export default async function StudentHistoryPage() {
  const { ctx } = await requireStudentModule("/admin/students/history");
  const [events, snapshot] = await Promise.all([
    loadStudentAuditTrail(ctx.tenantId, 100),
    loadCampusStudentSnapshot(ctx.tenantId),
  ]);
  return <HistoryCampusClient schoolName={ctx.tenantName} events={events} snapshot={snapshot} />;
}
