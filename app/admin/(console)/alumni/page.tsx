import { requireAdmin } from "@/lib/admin/server";
import AlumniDashboardConsole from "./AlumniDashboardConsole";

export default async function AlumniDashboardPage() {
  await requireAdmin("/admin/alumni");
  return <AlumniDashboardConsole />;
}
