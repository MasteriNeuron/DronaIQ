import { requireAdmin } from "@/lib/admin/server";
import WorkOrdersConsole from "./WorkOrdersConsole";

export default async function FacilitiesWorkOrdersPage() {
  await requireAdmin("/admin/facilities/work-orders");
  return <WorkOrdersConsole />;
}
