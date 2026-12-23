import { Suspense } from "react";
import ExecutionsConsole from "./ExecutionsConsole";
import { WfLoadingBlock } from "../_components/WorkflowUI";

export default function WorkflowExecutionsPage() {
  return (
    <Suspense fallback={<WfLoadingBlock label="Loading execution monitor..." />}>
      <ExecutionsConsole />
    </Suspense>
  );
}
