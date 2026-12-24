import type { ReactNode } from "react";
import "./compliance.css";
import { ComplianceSubNav } from "./_components/ComplianceSubNav";
import { InternalBasisBanner } from "./_components/ComplianceUI";

export default function ComplianceLayout({ children }: { children: ReactNode }) {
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
