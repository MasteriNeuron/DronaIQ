import { Suspense } from "react";
import GovernanceConsole from "./GovernanceConsole";
import { WfLoadingBlock } from "../_components/WorkflowUI";

export default function WorkflowGovernancePage() {
  return (
    <Suspense fallback={<WfLoadingBlock label="Loading workflow governance console..." />}>
      <GovernanceConsole />
    </Suspense>
  );
}
