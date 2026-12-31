import { requireAdmin } from "@/lib/admin/server";
import { EXT_PAGE_DUTIES } from "../_lib/duty-policy";
import { checkExtendedDayDuty } from "../_lib/server-guard";
import { ExtAccessDenied } from "../_components/ExtAccessDenied";
import EnrolmentsClient from "../_components/EnrolmentsClient";

const ROUTE = "/admin/extended-day/enrolments" as const;

export default async function Page() {
  const ctx = await requireAdmin("/admin/extended-day/enrolments");
  const requiredDuties = EXT_PAGE_DUTIES[ROUTE];
  const gate = await checkExtendedDayDuty(ctx, requiredDuties);
  if (!gate.allowed) {
    return <ExtAccessDenied area="Student Enrolments" requiredDuties={requiredDuties} />;
  }
  return <EnrolmentsClient />;
}
