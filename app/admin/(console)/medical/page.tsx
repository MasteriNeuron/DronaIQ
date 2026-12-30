import { requireAdmin } from "@/lib/admin/server";
import { MedicalOverviewConsole } from "./MedicalOverviewConsole";

export const dynamic = "force-dynamic";

export default async function MedicalOverviewPage() {
  await requireAdmin("/admin/medical");
  return <MedicalOverviewConsole />;
}
