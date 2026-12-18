import type { Metadata } from "next";
import { Card, PageHeader, Stat } from "@/components/admin/ui";
import Link from "next/link";
import { requireHqPermission } from "@/lib/hq/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Overview · Founder HQ", robots: { index: false, follow: false } };

export default async function HqOverview() {
  await requireHqPermission("hq:schools.read");
  const { data } = await createAdminClient().rpc("hq_overview");
  const o = (data ?? {}) as { trial?: number; active?: number; suspended?: number; students?: number; active_school_students?: number };
  return (
    <>
      <PageHeader title="Overview" subtitle="All schools on the platform" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card><Stat label="On trial" value={o.trial ?? 0} /></Card>
        <Card><Stat label="Active" value={o.active ?? 0} tone="ok" /></Card>
        <Card><Stat label="Suspended" value={o.suspended ?? 0} tone={(o.suspended ?? 0) > 0 ? "warn" : undefined} /></Card>
        <Card><Stat label="Students" value={(o.students ?? 0).toLocaleString("en-IN")} /></Card>
      </div>
      <Card title="Subscription billing" className="mt-4">
        <p className="text-sm text-slate-600">See verified subscription revenue, billing readiness, plan prices, and trial provisioning.</p>
        <Link href="/hq/billing" className="mt-3 inline-flex text-sm font-medium text-blue-800 underline">Open HQ billing</Link>
      </Card>
    </>
  );
}
