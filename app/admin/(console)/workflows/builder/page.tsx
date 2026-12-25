import { requireAdmin } from "@/lib/admin/server";
import { Suspense } from "react";
import WorkflowBuilderConsole from "./WorkflowBuilderConsole";
import { WfLoadingBlock } from "../_components/WorkflowUI";

export default async function WorkflowBuilderPage() {
  await requireAdmin("/admin/workflows/builder");
  return (
    <Suspense fallback={<WfLoadingBlock label="Loading visual workflow builder..." />}>
      <WorkflowBuilderConsole />
    </Suspense>
  );
}
