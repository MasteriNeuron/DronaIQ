import { requireAdmin } from "@/lib/admin/server";
import { Suspense } from "react";
import GovernanceConsole from "./GovernanceConsole";
import { WfLoadingBlock } from "../_components/WorkflowUI";

export default async function WorkflowGovernancePage() {
  await requireAdmin("/admin/workflows/governance");
  return (
    <Suspense fallback={<WfLoadingBlock label="Loading workflow governance console..." />}>
      <GovernanceConsole />
    </Suspense>
  );
}
