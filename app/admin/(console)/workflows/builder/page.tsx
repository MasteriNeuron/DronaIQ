import { Suspense } from "react";
import WorkflowBuilderConsole from "./WorkflowBuilderConsole";
import { WfLoadingBlock } from "../_components/WorkflowUI";

export default function WorkflowBuilderPage() {
  return (
    <Suspense fallback={<WfLoadingBlock label="Loading visual workflow builder..." />}>
      <WorkflowBuilderConsole />
    </Suspense>
  );
}
