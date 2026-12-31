import { requireAdmin } from "@/lib/admin/server";
import { EXT_PAGE_DUTIES } from "../_lib/duty-policy";
import { checkExtendedDayDuty } from "../_lib/server-guard";
import { ExtAccessDenied } from "../_components/ExtAccessDenied";
import AuthorisedPickupsClient from "../_components/AuthorisedPickupsClient";

const ROUTE = "/admin/extended-day/pickups" as const;

export default async function Page() {
  const ctx = await requireAdmin("/admin/extended-day/pickups");
  const requiredDuties = EXT_PAGE_DUTIES[ROUTE];
  const gate = await checkExtendedDayDuty(ctx, requiredDuties);
  if (!gate.allowed) {
    return <ExtAccessDenied area="Authorised Pickup & Custody Registry" requiredDuties={requiredDuties} />;
  }
  return <AuthorisedPickupsClient />;
}
