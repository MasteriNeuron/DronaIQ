import { requireAdmin } from "@/lib/admin/server";
import { EXT_PAGE_DUTIES } from "../_lib/duty-policy";
import { checkExtendedDayDuty } from "../_lib/server-guard";
import { ExtAccessDenied } from "../_components/ExtAccessDenied";
import WaitlistClient from "../_components/WaitlistClient";

const ROUTE = "/admin/extended-day/waitlist" as const;

export default async function Page() {
  const ctx = await requireAdmin("/admin/extended-day/waitlist");
  const requiredDuties = EXT_PAGE_DUTIES[ROUTE];
  const gate = await checkExtendedDayDuty(ctx, requiredDuties);
  if (!gate.allowed) {
    return <ExtAccessDenied area="Waitlist Queue" requiredDuties={requiredDuties} />;
  }
  return <WaitlistClient />;
}
