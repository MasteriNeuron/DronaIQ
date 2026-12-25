import { requireAdmin } from "@/lib/admin/server";
import type { ReactNode } from "react";
import "./helpdesk.css";
import { ChannelBoundaryBanner } from "./_components/HelpdeskUI";
import { HelpdeskSubNav } from "./_components/HelpdeskSubNav";

export default async function HelpdeskLayout({ children }: { children: ReactNode }) {
  await requireAdmin("/admin/helpdesk");
  return (
    <div className="hdk-shell">
      <div className="hdk-stack">
        <ChannelBoundaryBanner mode="admin" />
        <HelpdeskSubNav />
        {children}
      </div>
    </div>
  );
}
