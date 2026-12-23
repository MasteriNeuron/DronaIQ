import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/admin/server";
import EventsSubNav from "./_components/EventsSubNav";
import "./_styles/events.css";

export default async function EventsConsoleLayout({ children }: { children: ReactNode }) {
  await requireAdmin("/admin/events");

  return (
    <div className="ev-shell">
      <EventsSubNav />
      {children}
    </div>
  );
}
