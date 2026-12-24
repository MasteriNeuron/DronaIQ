import { requireAdmin } from "@/lib/admin/server";
import { EXT_PAGE_DUTIES } from "../_lib/duty-policy";
import { checkExtendedDayDuty } from "../_lib/server-guard";
import { ExtAccessDenied } from "../_components/ExtAccessDenied";
import ProgrammesClient from "../_components/ProgrammesClient";

const ROUTE = "/admin/extended-day/programmes" as const;

export default async function Page() {
  const ctx = await requireAdmin("/admin/extended-day/programmes");
  const requiredDuties = EXT_PAGE_DUTIES[ROUTE];
  const gate = await checkExtendedDayDuty(ctx, requiredDuties);
  if (!gate.allowed) {
    return <ExtAccessDenied area="Programmes & Schedules" requiredDuties={requiredDuties} />;
  }
  return <ProgrammesClient />;
}
