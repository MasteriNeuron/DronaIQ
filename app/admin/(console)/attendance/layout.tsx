import type { ReactNode } from "react";
import "./_styles/attendance.css";
import { AttendanceSubNav } from "./_components/AttendanceSubNav";

export default function AttendanceLayout({ children }: { children: ReactNode }) {
  return (
    <div className="att-root">
      <AttendanceSubNav />
      {children}
    </div>
  );
}
