import { requireAdmin } from "@/lib/admin/server";
import { EmergencyConsole } from "./EmergencyConsole";

export const dynamic = "force-dynamic";

export default async function EmergencyPage() {
  await requireAdmin("/admin/medical/emergency");
  return <EmergencyConsole />;
}
