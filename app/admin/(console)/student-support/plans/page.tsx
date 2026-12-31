import { requireAdmin } from "@/lib/admin/server";
import { M34_PAGE_DUTIES } from "../_lib/duty-policy";
import { checkM34Duty } from "../_lib/server-guard";
import { M34AccessDenied } from "../_components/M34AccessDenied";
import SupportPlansClient from "../_components/SupportPlansClient";

const ROUTE = "/admin/student-support/plans" as const;

export default async function Page() {
  const ctx = await requireAdmin("/admin/student-support/plans");
  const requiredDuties = M34_PAGE_DUTIES[ROUTE];
  const gate = await checkM34Duty(ctx, requiredDuties);
  if (!gate.allowed) {
    return <M34AccessDenied area="Individual Support Plans" workspace="student-support" requiredDuties={requiredDuties} />;
  }
  return <SupportPlansClient />;
}
