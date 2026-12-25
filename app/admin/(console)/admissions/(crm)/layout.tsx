import type { ReactNode } from "react";
import "../_styles/admissions.css";
import { AdmissionsSubNav } from "../_components/AdmissionsSubNav";

export default function AdmissionsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="m2-adm">
      <AdmissionsSubNav />
      {children}
    </div>
  );
}
