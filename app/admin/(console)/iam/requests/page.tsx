import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/server";
import { IamRequestsClient } from "../_components/IamRequestsClient";

export const metadata: Metadata = {
  title: "Access Requests · IAM · DronaIQ",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function IamRequestsPage() {
  const ctx = await requireAdmin("/admin/iam/requests");
  return <IamRequestsClient actorUserId={ctx.userId} />;
}
