import { requireAdmin } from "@/lib/admin/server";
import { ReportsConsole } from "./ReportsConsole";

export default async function TransportReportsPage() {
  await requireAdmin("/admin/transport/reports");
  return <ReportsConsole />;
}
