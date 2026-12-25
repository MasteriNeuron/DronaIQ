import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/server";
import { IamRolesGrantsClient } from "../_components/IamRolesGrantsClient";

export const metadata: Metadata = {
  title: "Roles & Temporary Grants · IAM · DronaIQ",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function IamRolesPage() {
  const ctx = await requireAdmin("/admin/iam/roles");
  return <IamRolesGrantsClient actorUserId={ctx.userId} />;
}
