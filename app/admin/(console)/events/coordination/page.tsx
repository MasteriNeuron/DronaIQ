import { requireAdmin } from "@/lib/admin/server";
import CoordinationConsole from "./CoordinationConsole";

export default async function EventsCoordinationPage() {
  await requireAdmin("/admin/events/coordination");
  return <CoordinationConsole />;
}
