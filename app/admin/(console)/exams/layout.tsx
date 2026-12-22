import type { ReactNode } from "react";
import "./_styles/exams.css";
import { ExamsSubNav } from "./_components/ExamsSubNav";

export default function ExamsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="ex-root">
      <ExamsSubNav />
      {children}
    </div>
  );
}
