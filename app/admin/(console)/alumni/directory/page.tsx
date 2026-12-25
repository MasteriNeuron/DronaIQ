import { requireAdmin } from "@/lib/admin/server";
import DirectoryConsole from "./DirectoryConsole";

export default async function AlumniDirectoryPage() {
  await requireAdmin("/admin/alumni/directory");
  return <DirectoryConsole />;
}
