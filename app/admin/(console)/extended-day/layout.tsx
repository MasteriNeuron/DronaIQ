import type { ReactNode } from "react";
import "./extended-day.css";
import { ExtDaySubNav } from "./_components/ExtDaySubNav";

export default function ExtendedDayLayout({ children }: { children: ReactNode }) {
  return (
    <div className="ext-shell">
      <ExtDaySubNav />
      {children}
    </div>
  );
}
