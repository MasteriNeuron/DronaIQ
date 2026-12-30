import React from "react";
import { requireAdmin } from "@/lib/admin/server";
import { AlumniSubNav } from "./_components/AlumniSubNav";
import "./_styles/alumni.css";

export default async function AlumniLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireAdmin("/admin/alumni");

  return (
    <div className="alu-shell">
      <AlumniSubNav />
      <main className="alu-container">{children}</main>
    </div>
  );
}
