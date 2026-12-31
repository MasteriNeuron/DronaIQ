import { requireAdmin } from "@/lib/admin/server";
import { EXT_PAGE_DUTIES } from "../_lib/duty-policy";
import { checkExtendedDayDuty } from "../_lib/server-guard";
import { ExtAccessDenied } from "../_components/ExtAccessDenied";
import ExtendedDayBillingClient from "../_components/ExtendedDayBillingClient";

const ROUTE = "/admin/extended-day/billing" as const;

export default async function Page() {
  const ctx = await requireAdmin("/admin/extended-day/billing");
  const requiredDuties = EXT_PAGE_DUTIES[ROUTE];
  const gate = await checkExtendedDayDuty(ctx, requiredDuties);
  if (!gate.allowed) {
    return <ExtAccessDenied area="Extended-Day Billing & Refunds" requiredDuties={requiredDuties} />;
  }
  return <ExtendedDayBillingClient />;
}
