import { requireStudentModule } from "../_lib/access";
import { DocumentsCertificatesClient } from "../_components/DocumentsCertificatesClient";

export const dynamic = "force-dynamic";

export default async function StudentDocumentsPage() {
  const { ctx, perms } = await requireStudentModule("/admin/students/documents");
  return <DocumentsCertificatesClient tenantId={ctx.tenantId} perms={perms} />;
}
