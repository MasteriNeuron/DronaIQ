import { requireAdmin } from "@/lib/admin/server";
import { OperationsConsole } from "./OperationsConsole";

export default async function TransportOperationsPage() {
  await requireAdmin("/admin/transport/operations");
  return <OperationsConsole />;
}
