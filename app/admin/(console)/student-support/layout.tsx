import React from "react";
import "./support.css";
import { SupportSubNav } from "./_components/SupportSubNav";

export default function StudentSupportLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="sup-shell">
      <a href="#m34-support-main" className="sup-skip-link">
        Skip to Student Support workspace
      </a>
      <SupportSubNav />
      <main id="m34-support-main" tabIndex={-1} aria-label="Student Support and Inclusion Workspace">
        {children}
      </main>
    </div>
  );
}
