import React from "react";
import "./safeguarding.css";
import { SafeguardingSubNav } from "./_components/SafeguardingSubNav";

export default function SafeguardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="sg-shell">
      <a href="#m34-safeguarding-main" className="sg-skip-link">
        Skip to Restricted Safeguarding Command Centre
      </a>
      <SafeguardingSubNav />
      <main id="m34-safeguarding-main" tabIndex={-1} aria-label="Restricted Safeguarding Command Centre">
        {children}
      </main>
    </div>
  );
}
