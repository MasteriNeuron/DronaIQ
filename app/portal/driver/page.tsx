import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { DriverStops, type DriverTrip } from "@/components/driver/DriverStops";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Driver | DronaIQ", robots: { index: false, follow: false } };

/** The driver's screen for the trip that is running now. Needs transport:manage; everyone else gets a 404. */
export default async function DriverPage() {
  const session = await getServerPortalSession();
  if (!session) redirect(`/login?next=${encodeURIComponent("/portal/driver")}`);
  if (!sessionCan(session, "transport:manage")) notFound();
  const db = createAdminClient();
  const T = session.tenantId;
  const { data: trips } = await db.from("transport_trips").select("id, route_id, direction, last_stop_id, started_at").eq("tenant_id", T).eq("status", "in_progress").order("started_at", { ascending: false }).limit(1);
  const t = trips?.[0];
  if (!t) return <main><h1>No trip is running</h1><p>Ask the office to start your trip. / कार्यालय से यात्रा शुरू करवाएँ।</p></main>;
  const [{ data: route }, { data: stops }, { data: asg }] = await Promise.all([
    db.from("transport_routes").select("route_code").eq("tenant_id", T).eq("id", t.route_id).maybeSingle(),
    db.from("transport_stops").select("id, name, stop_order").eq("tenant_id", T).eq("route_id", t.route_id).order("stop_order"),
    db.from("student_transport_assignments").select("pickup_stop_id, drop_stop_id").eq("tenant_id", T).eq("route_id", t.route_id).eq("status", "active"),
  ]);
  const col = t.direction === "pickup" ? "pickup_stop_id" : "drop_stop_id";
  const count = new Map<string, number>();
  for (const a of (asg ?? []) as Record<string, string>[]) count.set(a[col]!, (count.get(a[col]!) ?? 0) + 1);
  const trip: DriverTrip = {
    id: t.id as string, routeCode: (route?.route_code as string | undefined) ?? "", direction: t.direction as "pickup" | "drop", lastStopId: (t.last_stop_id as string | null) ?? null,
    stops: (stops ?? []).map((x) => ({ id: x.id as string, name: x.name as string, order: x.stop_order as number, waiting: count.get(x.id as string) ?? 0 })),
  };
  return <DriverStops trip={trip} />;
}
