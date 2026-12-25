import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/admin/server";
import { HostelSubNav } from "./_components/HostelSubNav";
import "./_styles/hostel.css";

export const metadata = {
  title: "Hostel & Boarding · DronaIQ",
};

export default async function HostelLayout({ children }: { children: ReactNode }) {
  await requireAdmin("/admin/hostel");

  return (
    <div className="hst-shell">
      <HostelSubNav />
      {children}
    </div>
  );
}
