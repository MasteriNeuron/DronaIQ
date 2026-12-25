import { requireAdmin } from "@/lib/admin/server";
import type { ReactNode } from "react";
import "../compliance.css";
import { ComplianceSubNav } from "../_components/ComplianceSubNav";
import { InternalBasisBanner } from "../_components/ComplianceUI";

export default async function ComplianceLayout({ children }: { children: ReactNode }) {
  await requireAdmin("/admin/compliance");
  return (
    <div className="cmp-shell">
      <div className="cmp-stack">
        <InternalBasisBanner />
        <ComplianceSubNav />
        {children}
      </div>
    </div>
  );
}
