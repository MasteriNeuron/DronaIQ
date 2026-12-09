import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { DriverStops } from "@/components/driver/DriverStops";

export const metadata: Metadata = { title: "Driver fixture", robots: { index: false, follow: false } };

/** The driver screen without a sign-in, for browser tests. A 404 unless DQ_UI_FIXTURES=1. */
export default async function Page({ searchParams }: { searchParams: Promise<{ night?: string }> }) {
  await connection();
  if (process.env.DQ_UI_FIXTURES !== "1") notFound();
  const { night } = await searchParams;
  return <DriverStops initialNight={night === "1"} trip={{ id: "tr1", routeCode: "R-4", direction: "pickup", lastStopId: null, stops: [
    { id: "s1", name: "Green Park Gate", order: 1, waiting: 3 }, { id: "s2", name: "Model Town Chowk", order: 2, waiting: 5 }, { id: "s3", name: "Rly Station Road", order: 3, waiting: 0 },
  ] }} />;
}
