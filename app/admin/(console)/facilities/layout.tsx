import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/server";
import { FacilitiesSubNav } from "./_components/FacilitiesSubNav";
import "./_styles/facilities.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Facilities & Maintenance | DronaIQ",
  description: "Campus buildings, M17 asset maintenance, work orders, preventive inspections, emergencies, parts, and M12 cost governance.",
  robots: { index: false, follow: false },
};

export default async function FacilitiesConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin("/admin/facilities");
  return (
    <div className="fac-shell">
      <FacilitiesSubNav />
      {children}
    </div>
  );
}
