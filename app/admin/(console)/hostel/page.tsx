import { requireAdmin } from "@/lib/admin/server";
import { HostelDashboardConsole } from "./HostelDashboardConsole";

export default async function HostelDashboardPage() {
  await requireAdmin("/admin/hostel");
  return <HostelDashboardConsole />;
}
