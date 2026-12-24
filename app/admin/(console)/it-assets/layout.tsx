import type { ReactNode } from "react";
import "./it-assets.css";
import { ItAssetsSubNav } from "./_components/ItAssetsSubNav";

export default function ItAssetsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="itm-shell">
      <ItAssetsSubNav />
      {children}
    </div>
  );
}
