import React from "react";
import { requireAdmin } from "@/lib/admin/server";
import { CafeteriaSubNav } from "./_components/CafeteriaSubNav";
import "./_styles/cafeteria.css";

export default async function CafeteriaLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireAdmin("/admin/cafeteria");

  return (
    <div className="caf-shell">
      <CafeteriaSubNav />
      <main className="caf-container">{children}</main>
    </div>
  );
}
