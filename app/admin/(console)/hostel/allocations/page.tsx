import { requireAdmin } from "@/lib/admin/server";
import { AllocationsConsole } from "./AllocationsConsole";

export default async function HostelAllocationsPage() {
  await requireAdmin("/admin/hostel/allocations");
  return <AllocationsConsole />;
}
