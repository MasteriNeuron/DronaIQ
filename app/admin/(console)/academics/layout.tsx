import type { ReactNode } from "react";
import "./_styles/academics.css";

export default function AcademicsLayout({ children }: { children: ReactNode }) {
  return <div className="m5-shell mx-auto max-w-[1440px] space-y-6 pb-12">{children}</div>;
}
