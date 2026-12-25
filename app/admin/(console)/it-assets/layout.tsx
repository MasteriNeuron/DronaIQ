import { requireAdmin } from "@/lib/admin/server";
import type { ReactNode } from "react";
import "./it-assets.css";
import { ItAssetsSubNav } from "./_components/ItAssetsSubNav";

export default async function ItAssetsLayout({ children }: { children: ReactNode }) {
  await requireAdmin("/admin/it-assets");
  return (
    <div className="itm-shell">
      <ItAssetsSubNav />
      {children}
    </div>
  );
}
