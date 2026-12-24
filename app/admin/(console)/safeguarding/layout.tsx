import React from "react";
import { requireAdmin } from "@/lib/admin/server";
import "./safeguarding.css";
import { SafeguardingSubNav } from "./_components/SafeguardingSubNav";

export default async function SafeguardingLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin("/admin/safeguarding");
  return (
    <div className="sg-shell">
      <a href="#m34-sg-main" className="sg-skip-link">
        Skip to Restricted Safeguarding workspace
      </a>
      <SafeguardingSubNav />
      <main id="m34-sg-main" tabIndex={-1} aria-label="Restricted Safeguarding Command Centre">
        {children}
      </main>
    </div>
  );
}
