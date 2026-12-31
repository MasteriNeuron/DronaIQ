import { requireAdmin } from "@/lib/admin/server";
import { EXT_PAGE_DUTIES } from "../_lib/duty-policy";
import { checkExtendedDayDuty } from "../_lib/server-guard";
import { ExtAccessDenied } from "../_components/ExtAccessDenied";
import SessionsClient from "../_components/SessionsClient";

const ROUTE = "/admin/extended-day/sessions" as const;

export default async function Page() {
  const ctx = await requireAdmin("/admin/extended-day/sessions");
  const requiredDuties = EXT_PAGE_DUTIES[ROUTE];
  const gate = await checkExtendedDayDuty(ctx, requiredDuties);
  if (!gate.allowed) {
    return <ExtAccessDenied area="Sessions & Supervision Ratios" requiredDuties={requiredDuties} />;
  }
  return <SessionsClient />;
}
