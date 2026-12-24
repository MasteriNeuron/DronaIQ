import { requireAdmin } from "@/lib/admin/server";
import DirectoryConsole from "./DirectoryConsole";

export default async function FacilitiesDirectoryPage() {
  await requireAdmin("/admin/facilities/directory");
  return <DirectoryConsole />;
}
