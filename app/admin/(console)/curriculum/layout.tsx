import type { ReactNode } from "react";
import "./_styles/curriculum.css";

export default function CurriculumLayout({ children }: { children: ReactNode }) {
  return <div className="m6-shell mx-auto max-w-[1440px] space-y-6 pb-12">{children}</div>;
}
