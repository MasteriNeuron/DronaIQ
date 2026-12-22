import type { ReactNode } from "react";
import { WebsiteSubNav } from "./_components/WebsiteSubNav";

export default function WebsiteSectionLayout({ children }: { children: ReactNode }) {
  return (
    <div>
      <WebsiteSubNav />
      {children}
    </div>
  );
}
