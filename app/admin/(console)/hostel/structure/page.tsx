import { requireAdmin } from "@/lib/admin/server";
import { StructureConsole } from "./StructureConsole";

export default async function HostelStructurePage() {
  await requireAdmin("/admin/hostel/structure");
  return <StructureConsole />;
}
