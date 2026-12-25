import type { ReactNode } from "react";
import "./_styles/family.css";
import { FamilySubNav } from "./_components/FamilySubNav";

export default function FamiliesLayout({ children }: { children: ReactNode }) {
  return (
    <div className="m4-family">
      <FamilySubNav />
      {children}
    </div>
  );
}
