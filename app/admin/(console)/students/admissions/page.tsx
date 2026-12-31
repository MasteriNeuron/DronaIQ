import { requireStudentModule } from "../_lib/access";
import { AdmissionsIntakeClient } from "../_components/AdmissionsIntakeClient";

export const dynamic = "force-dynamic";

export default async function StudentAdmissionsPage() {
  const { ctx, perms } = await requireStudentModule("/admin/students/admissions");
  return <AdmissionsIntakeClient tenantId={ctx.tenantId} schoolName={ctx.tenantName} perms={perms} />;
}
