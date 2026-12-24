import "server-only";
import { supportFor } from "@/lib/modules/student-support/http";
import type { DutyRole, MyDuty } from "./api";
import { hasRequiredM34Duty } from "./duty-policy";

export interface M34DutyGateResult {
  allowed: boolean;
  duties: MyDuty[];
}

/**
 * Server-side M34 duty gate.
 * Calls sp_my_duties_v1 for the verified session actor and fails closed on any error.
 * For individual safeguarding case views (/admin/safeguarding/cases/[id]), an active
 * single-case read-only break-glass grant is also checked authoritatively via sg_case_get_v1
 * so break-glass reviewers can view ONLY their approved case while all other actors fail closed.
 */
export async function checkM34Duty(
  ctx: { tenantId: string; userId: string },
  requiredDuties: readonly DutyRole[],
  options?: { safeguardingCaseId?: string },
): Promise<M34DutyGateResult> {
  try {
    const raw = await supportFor().myDuties({ tenantId: ctx.tenantId, userId: ctx.userId });
    const duties: MyDuty[] = Array.isArray(raw) ? (raw as MyDuty[]) : [];
    if (hasRequiredM34Duty(duties, requiredDuties)) {
      return { allowed: true, duties };
    }
    if (options?.safeguardingCaseId) {
      try {
        await supportFor().getCase(
          { tenantId: ctx.tenantId, userId: ctx.userId },
          options.safeguardingCaseId,
        );
        return { allowed: true, duties };
      } catch {
        return { allowed: false, duties };
      }
    }
    return { allowed: false, duties };
  } catch {
    return { allowed: false, duties: [] };
  }
}
