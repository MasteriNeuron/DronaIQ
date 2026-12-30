import { requireAdmin } from "@/lib/admin/server";
import { M34_PAGE_DUTIES } from "../_lib/duty-policy";
import { checkM34Duty } from "../_lib/server-guard";
import { M34AccessDenied } from "../_components/M34AccessDenied";
import SupportGovernanceClient from "../_components/SupportGovernanceClient";

const ROUTE = "/admin/student-support/governance" as const;

export default async function Page() {
  const ctx = await requireAdmin("/admin/student-support/governance");
  const requiredDuties = M34_PAGE_DUTIES[ROUTE];
  const gate = await checkM34Duty(ctx, requiredDuties);
  if (!gate.allowed) {
    return <M34AccessDenied area="Module 34 Duties & Governance" workspace="student-support" requiredDuties={requiredDuties} />;
  }
  return <SupportGovernanceClient />;
}
