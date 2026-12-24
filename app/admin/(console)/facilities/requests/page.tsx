import { requireAdmin } from "@/lib/admin/server";
import RequestsConsole from "./RequestsConsole";

export default async function FacilitiesRequestsPage() {
  await requireAdmin("/admin/facilities/requests");
  return <RequestsConsole />;
}
