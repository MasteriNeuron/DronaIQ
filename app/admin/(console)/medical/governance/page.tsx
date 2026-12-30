import { requireAdmin } from "@/lib/admin/server";
import { GovernanceConsole } from "./GovernanceConsole";

export const dynamic = "force-dynamic";

export default async function MedicalGovernancePage() {
  await requireAdmin("/admin/medical/governance");
  return <GovernanceConsole />;
}
