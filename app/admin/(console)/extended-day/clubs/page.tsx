import { requireAdmin } from "@/lib/admin/server";
import { EXT_PAGE_DUTIES } from "../_lib/duty-policy";
import { checkExtendedDayDuty } from "../_lib/server-guard";
import { ExtAccessDenied } from "../_components/ExtAccessDenied";
import ClubsClient from "../_components/ClubsClient";

const ROUTE = "/admin/extended-day/clubs" as const;

export default async function Page() {
  const ctx = await requireAdmin("/admin/extended-day/clubs");
  const requiredDuties = EXT_PAGE_DUTIES[ROUTE];
  const gate = await checkExtendedDayDuty(ctx, requiredDuties);
  if (!gate.allowed) {
    return <ExtAccessDenied area="M24 Clubs Integration" requiredDuties={requiredDuties} />;
  }
  return <ClubsClient />;
}
