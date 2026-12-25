import { requireAdmin } from "@/lib/admin/server";
import DocumentsConsole from "./DocumentsConsole";

export default async function AlumniDocumentsPage() {
  await requireAdmin("/admin/alumni/documents");
  return <DocumentsConsole />;
}
