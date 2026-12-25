import { requireAdmin } from "@/lib/admin/server";
import { ClinicVisitsConsole } from "./ClinicVisitsConsole";

export const dynamic = "force-dynamic";

export default async function ClinicVisitsPage() {
  await requireAdmin("/admin/medical/clinic");
  return <ClinicVisitsConsole />;
}
