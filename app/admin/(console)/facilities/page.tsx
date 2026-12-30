import { requireAdmin } from "@/lib/admin/server";
import FacilitiesDashboardConsole from "./FacilitiesDashboardConsole";

export default async function FacilitiesDashboardPage() {
  await requireAdmin("/admin/facilities");
  return <FacilitiesDashboardConsole />;
}
