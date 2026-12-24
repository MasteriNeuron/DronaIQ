import "server-only";
import type { AdminContext } from "@/lib/admin/access";
import { extFor } from "@/lib/modules/extended-day/http";
import { hasRequiredExtDuty, type ExtAccessSnapshot, type ExtDutyRole } from "./duty-policy";

export { EXT_PAGE_DUTIES, hasRequiredExtDuty, type ExtAccessSnapshot, type ExtDutyRole } from "./duty-policy";

export async function checkExtendedDayDuty(
  ctx: Pick<AdminContext, "tenantId" | "userId">,
  requiredDuties: readonly ExtDutyRole[],
): Promise<{ allowed: boolean; access: ExtAccessSnapshot | null }> {
  try {
    const raw = (await extFor().myAccess({
      tenantId: ctx.tenantId,
      userId: ctx.userId,
    })) as ExtAccessSnapshot | null;
    return {
      allowed: hasRequiredExtDuty(raw, requiredDuties),
      access: raw,
    };
  } catch {
    // Fail closed without disclosing whether tenant records exist.
    return { allowed: false, access: null };
  }
}
