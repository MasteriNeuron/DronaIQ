import React from "react";
import "./safeguarding.css";
import { SafeguardingSubNav } from "./_components/SafeguardingSubNav";

export default function SafeguardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="sg-shell">
      <SafeguardingSubNav />
      {children}
    </div>
  );
}
