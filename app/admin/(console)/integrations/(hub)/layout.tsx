import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/admin/server";
import { IntegrationsSubNav } from "../_components/IntegrationsSubNav";
import "../_styles/integrations.css";

export default async function IntegrationsLayout({ children }: { children: ReactNode }) {
  const ctx = await requireAdmin("/admin/integrations");

  return (
    <div className="int-shell">
      <header className="int-header">
        <div>
          <h1 className="int-header-title">Integrations &amp; External Services</h1>
          <p className="int-header-sub">
            Provider connections, encrypted write-only credentials, webhook deliveries, sync jobs,
            and operational telemetry for role <span className="int-mono">{ctx.role}</span>.
          </p>
        </div>
        <span className="int-policy-pill">
          Write-only secrets · Zero secret display · Live backend status only
        </span>
      </header>
      <IntegrationsSubNav />
      {children}
    </div>
  );
}
