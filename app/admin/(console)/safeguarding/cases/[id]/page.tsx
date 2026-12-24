import { requireAdmin } from "@/lib/admin/server";
import { M34_PAGE_DUTIES } from "../../../student-support/_lib/duty-policy";
import { checkM34Duty } from "../../../student-support/_lib/server-guard";
import { M34AccessDenied } from "../../../student-support/_components/M34AccessDenied";
import SafeguardingCaseDetailClient from "../../_components/SafeguardingCaseDetailClient";

const ROUTE = "/admin/safeguarding/cases" as const;

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAdmin("/admin/safeguarding/cases");
  const { id } = await params;
  const requiredDuties = M34_PAGE_DUTIES[ROUTE];
  const gate = await checkM34Duty(
    ctx,
    requiredDuties,
    { safeguardingCaseId: id },
  );
  if (!gate.allowed) {
    return <M34AccessDenied area="Restricted Safeguarding Case" workspace="safeguarding" requiredDuties={requiredDuties} />;
  }
  return <SafeguardingCaseDetailClient />;
}
