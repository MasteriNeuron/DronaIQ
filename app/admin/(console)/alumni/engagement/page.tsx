import { requireAdmin } from "@/lib/admin/server";
import EngagementConsole from "./EngagementConsole";

export default async function AlumniEngagementPage() {
  await requireAdmin("/admin/alumni/engagement");
  return <EngagementConsole />;
}
