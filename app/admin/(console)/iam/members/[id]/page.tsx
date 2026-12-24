import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/server";
import { IamMemberDetailClient } from "../../_components/IamMemberDetailClient";

export const metadata: Metadata = {
  title: "Member Access Detail · IAM · DronaIQ",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function IamMemberDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requireAdmin("/admin/iam/members");
  const { id } = await params;
  return <IamMemberDetailClient membershipId={id} actorUserId={ctx.userId} />;
}
