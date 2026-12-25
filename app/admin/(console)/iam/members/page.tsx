import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/server";
import { IamMembersClient } from "../_components/IamMembersClient";

export const metadata: Metadata = {
  title: "Identity Directory · IAM · DronaIQ",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function IamMembersPage() {
  const ctx = await requireAdmin("/admin/iam/members");
  return <IamMembersClient actorUserId={ctx.userId} />;
}
