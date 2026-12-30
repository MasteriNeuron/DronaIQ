import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/admin/server";
import { AnalyticsSubNav } from "./_components/AnalyticsSubNav";
import "./_styles/analytics.css";

export default async function AnalyticsLayout({ children }: { children: ReactNode }) {
  const ctx = await requireAdmin("/admin/analytics");

  return (
    <div className="an-shell">
      <header className="an-header">
        <div>
          <h1 className="an-header-title">Analytics &amp; Reporting</h1>
          <p className="an-header-sub">
            Campus-scoped operational dashboards, catalog reports, scheduled exports, and MIS
            summaries for role <span className="an-mono">{ctx.role}</span>.
          </p>
        </div>
        <span className="an-policy-pill">
          Aggregate-only · Small groups withheld · No M22/M34 student PII
        </span>
      </header>
      <AnalyticsSubNav />
      {children}
    </div>
  );
}
