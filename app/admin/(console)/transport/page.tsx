import { requireAdmin } from "@/lib/admin/server";
import { TransportOverviewConsole } from "./TransportOverviewConsole";

export default async function TransportOverviewPage() {
  await requireAdmin("/admin/transport");
  return <TransportOverviewConsole />;
}
