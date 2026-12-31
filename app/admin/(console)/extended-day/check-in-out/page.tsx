import { requireAdmin } from "@/lib/admin/server";
import { EXT_PAGE_DUTIES } from "../_lib/duty-policy";
import { checkExtendedDayDuty } from "../_lib/server-guard";
import { ExtAccessDenied } from "../_components/ExtAccessDenied";
import CheckInOutClient from "../_components/CheckInOutClient";

const ROUTE = "/admin/extended-day/check-in-out" as const;

export default async function Page() {
  const ctx = await requireAdmin("/admin/extended-day/check-in-out");
  const requiredDuties = EXT_PAGE_DUTIES[ROUTE];
  const gate = await checkExtendedDayDuty(ctx, requiredDuties);
  if (!gate.allowed) {
    return <ExtAccessDenied area="Check-In & Verified Pickup Desk" requiredDuties={requiredDuties} />;
  }
  return <CheckInOutClient />;
}
