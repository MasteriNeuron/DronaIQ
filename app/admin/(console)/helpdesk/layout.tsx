import type { ReactNode } from "react";
import "./helpdesk.css";
import { ChannelBoundaryBanner } from "./_components/HelpdeskUI";
import { HelpdeskSubNav } from "./_components/HelpdeskSubNav";

export default function HelpdeskLayout({ children }: { children: ReactNode }) {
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
