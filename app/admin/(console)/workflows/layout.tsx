import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/admin/server";
import WorkflowSubNav from "./_components/WorkflowSubNav";
import "./_styles/workflows.css";

export default async function WorkflowsConsoleLayout({ children }: { children: ReactNode }) {
  await requireAdmin("/admin/workflows");

  return (
    <div className="wf-shell">
      <WorkflowSubNav />
      {children}
    </div>
  );
}
