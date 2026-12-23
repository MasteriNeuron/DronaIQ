import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/admin/server";
import { TransportSubNav } from "./_components/TransportSubNav";
import "./_styles/transport.css";

export default async function TransportLayout({ children }: { children: ReactNode }) {
  await requireAdmin("/admin/transport");
  return (
    <div className="trn-shell">
      <TransportSubNav />
      {children}
    </div>
  );
}
