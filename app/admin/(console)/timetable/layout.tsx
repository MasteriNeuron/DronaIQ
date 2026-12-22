import type { ReactNode } from "react";
import "./_styles/timetable.css";
import { TimetableSubNav } from "./_components/TimetableSubNav";

export default function TimetableLayout({ children }: { children: ReactNode }) {
  return (
    <div className="tt-root">
      <TimetableSubNav />
      {children}
    </div>
  );
}
