import { requireAdmin } from "@/lib/admin/server";
import { FleetConsole } from "./FleetConsole";

export default async function TransportFleetPage() {
  await requireAdmin("/admin/transport/fleet");
  return <FleetConsole />;
}
