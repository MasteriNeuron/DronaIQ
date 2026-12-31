import { requireAdmin } from "@/lib/admin/server";
import { EXT_PAGE_DUTIES } from "../_lib/duty-policy";
import { checkExtendedDayDuty } from "../_lib/server-guard";
import { ExtAccessDenied } from "../_components/ExtAccessDenied";
import StaffSupervisionClient from "../_components/StaffSupervisionClient";

const ROUTE = "/admin/extended-day/staff" as const;

export default async function Page() {
  const ctx = await requireAdmin("/admin/extended-day/staff");
  const requiredDuties = EXT_PAGE_DUTIES[ROUTE];
  const gate = await checkExtendedDayDuty(ctx, requiredDuties);
  if (!gate.allowed) {
    return <ExtAccessDenied area="Staff & M35 Duty Assignments" requiredDuties={requiredDuties} />;
  }
  return <StaffSupervisionClient />;
}
