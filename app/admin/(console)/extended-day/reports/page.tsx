import { requireAdmin } from "@/lib/admin/server";
import { EXT_PAGE_DUTIES } from "../_lib/duty-policy";
import { checkExtendedDayDuty } from "../_lib/server-guard";
import { ExtAccessDenied } from "../_components/ExtAccessDenied";
import ExtendedDayReportsClient from "../_components/ExtendedDayReportsClient";

const ROUTE = "/admin/extended-day/reports" as const;

export default async function Page() {
  const ctx = await requireAdmin("/admin/extended-day/reports");
  const requiredDuties = EXT_PAGE_DUTIES[ROUTE];
  const gate = await checkExtendedDayDuty(ctx, requiredDuties);
  if (!gate.allowed) {
    return <ExtAccessDenied area="Extended-Day Reports & Audit Log" requiredDuties={requiredDuties} />;
  }
  return <ExtendedDayReportsClient />;
}
