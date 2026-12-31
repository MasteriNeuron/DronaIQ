import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/admin/server";
import "./extended-day.css";
import { ExtDaySubNav } from "./_components/ExtDaySubNav";

export default async function ExtendedDayLayout({ children }: { children: ReactNode }) {
  await requireAdmin("/admin/extended-day");
  return (
    <div className="ext-shell">
      <a href="#ext-main-content" className="ext-skip-link">
        Skip to Extended Day &amp; Clubs workspace
      </a>
      <ExtDaySubNav />
      <main id="ext-main-content" tabIndex={-1} aria-label="Extended Day and Clubs Console">
        {children}
      </main>
    </div>
  );
}
