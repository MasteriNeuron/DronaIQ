import { requireAdmin } from "@/lib/admin/server";
import { LeaveConsole } from "./LeaveConsole";

export default async function HostelLeavePage() {
  await requireAdmin("/admin/hostel/leave");
  return <LeaveConsole />;
}
