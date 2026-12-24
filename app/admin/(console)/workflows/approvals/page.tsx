import { requireAdmin } from "@/lib/admin/server";
import ApprovalsConsole from "./ApprovalsConsole";

export default async function WorkflowApprovalsPage() {
  await requireAdmin("/admin/workflows/approvals");
  return <ApprovalsConsole />;
}
