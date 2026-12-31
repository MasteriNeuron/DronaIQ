import { requireAdmin } from "@/lib/admin/server";
import { ApplicationsConsole } from "./ApplicationsConsole";

export default async function HostelApplicationsPage() {
  await requireAdmin("/admin/hostel/applications");
  return <ApplicationsConsole />;
}
