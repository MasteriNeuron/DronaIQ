import type { ReactNode } from "react";
import "../_styles/studio.css";
import { WebsiteSubNav } from "../_components/WebsiteSubNav";

export default function WebsiteSectionLayout({ children }: { children: ReactNode }) {
  return (
    <div className="m1-studio">
      <WebsiteSubNav />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
