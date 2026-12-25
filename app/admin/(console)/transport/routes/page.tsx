import { requireAdmin } from "@/lib/admin/server";
import { RoutesConsole } from "./RoutesConsole";

export default async function TransportRoutesPage() {
  await requireAdmin("/admin/transport/routes");
  return <RoutesConsole />;
}
