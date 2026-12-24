import { requireAdmin } from "@/lib/admin/server";
import { OperationsConsole } from "./OperationsConsole";

export default async function HostelOperationsPage() {
  await requireAdmin("/admin/hostel/operations");
  return <OperationsConsole />;
}
