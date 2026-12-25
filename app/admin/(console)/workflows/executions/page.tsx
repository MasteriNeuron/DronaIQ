import { requireAdmin } from "@/lib/admin/server";
import { Suspense } from "react";
import ExecutionsConsole from "./ExecutionsConsole";
import { WfLoadingBlock } from "../_components/WorkflowUI";

export default async function WorkflowExecutionsPage() {
  await requireAdmin("/admin/workflows/executions");
  return (
    <Suspense fallback={<WfLoadingBlock label="Loading execution monitor..." />}>
      <ExecutionsConsole />
    </Suspense>
  );
}
