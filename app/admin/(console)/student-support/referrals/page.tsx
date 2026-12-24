import { requireAdmin } from "@/lib/admin/server";
import { M34_PAGE_DUTIES } from "../_lib/duty-policy";
import { checkM34Duty } from "../_lib/server-guard";
import { M34AccessDenied } from "../_components/M34AccessDenied";
import ReferralsClient from "../_components/ReferralsClient";

const ROUTE = "/admin/student-support/referrals" as const;

export default async function Page() {
  const ctx = await requireAdmin("/admin/student-support/referrals");
  const requiredDuties = M34_PAGE_DUTIES[ROUTE];
  const gate = await checkM34Duty(ctx, requiredDuties);
  if (!gate.allowed) {
    return <M34AccessDenied area="Support Referrals & Collaboration" workspace="student-support" requiredDuties={requiredDuties} />;
  }
  return <ReferralsClient />;
}
