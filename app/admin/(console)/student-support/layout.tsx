import React from "react";
import "./support.css";
import { SupportSubNav } from "./_components/SupportSubNav";

export default function StudentSupportLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="sup-shell">
      <SupportSubNav />
      {children}
    </div>
  );
}
