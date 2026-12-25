import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/server";
import { IamOverviewClient } from "./_components/IamOverviewClient";

export const metadata: Metadata = {
  title: "IAM Overview · DronaIQ",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function IamOverviewPage() {
  const ctx = await requireAdmin("/admin/iam");
  return <IamOverviewClient actorUserId={ctx.userId} tenantName={ctx.tenantName} />;
}
