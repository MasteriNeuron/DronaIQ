import { requireStudentModule } from "./_lib/access";
import { StudentsDirectoryClient } from "./_components/StudentsDirectoryClient";

export const dynamic = "force-dynamic";

export default async function StudentsDirectoryPage() {
  const { ctx, perms } = await requireStudentModule("/admin/students");
  return <StudentsDirectoryClient tenantId={ctx.tenantId} perms={perms} />;
}
