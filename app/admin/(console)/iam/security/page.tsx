import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/server";
import { IamSecurityClient } from "../_components/IamSecurityClient";

export const metadata: Metadata = {
  title: "Policy, MFA & Audit · IAM · DronaIQ",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function IamSecurityPage() {
  const ctx = await requireAdmin("/admin/iam/security");
  return <IamSecurityClient actorUserId={ctx.userId} />;
}
