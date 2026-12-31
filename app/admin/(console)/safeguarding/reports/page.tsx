import { requireAdmin } from "@/lib/admin/server";
import { M34_PAGE_DUTIES } from "../../student-support/_lib/duty-policy";
import { checkM34Duty } from "../../student-support/_lib/server-guard";
import { M34AccessDenied } from "../../student-support/_components/M34AccessDenied";
import SafeguardingReportsClient from "../_components/SafeguardingReportsClient";

const ROUTE = "/admin/safeguarding/reports" as const;

export default async function Page() {
  const ctx = await requireAdmin("/admin/safeguarding/reports");
  const requiredDuties = M34_PAGE_DUTIES[ROUTE];
  const gate = await checkM34Duty(ctx, requiredDuties);
  if (!gate.allowed) {
    return <M34AccessDenied area="Safeguarding Aggregate Reports" workspace="safeguarding" requiredDuties={requiredDuties} />;
  }
  return <SafeguardingReportsClient />;
}
