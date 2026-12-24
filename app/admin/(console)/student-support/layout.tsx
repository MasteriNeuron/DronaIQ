import React from "react";
import { requireAdmin } from "@/lib/admin/server";
import "./support.css";
import { SupportSubNav } from "./_components/SupportSubNav";

export default async function StudentSupportLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin("/admin/student-support");
  return (
    <div className="sup-shell">
      <a href="#m34-support-main" className="sup-skip-link">
        Skip to Student Support &amp; Inclusion workspace
      </a>
      <SupportSubNav />
      <main id="m34-support-main" tabIndex={-1} aria-label="Student Support and Inclusion Console">
        {children}
      </main>
    </div>
  );
}
