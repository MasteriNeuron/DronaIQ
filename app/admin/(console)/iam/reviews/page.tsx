import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/server";
import { IamReviewsClient } from "../_components/IamReviewsClient";

export const metadata: Metadata = {
  title: "Access Reviews · IAM · DronaIQ",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function IamReviewsPage() {
  const ctx = await requireAdmin("/admin/iam/reviews");
  return <IamReviewsClient actorUserId={ctx.userId} />;
}
