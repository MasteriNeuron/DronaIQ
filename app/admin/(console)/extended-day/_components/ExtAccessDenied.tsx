import Link from "next/link";
import type { ExtDutyRole } from "../_lib/duty-policy";

function formatDuty(role: ExtDutyRole): string {
  return role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function ExtAccessDenied({
  area,
  requiredDuties,
}: {
  area: string;
  requiredDuties: readonly ExtDutyRole[];
}) {
  return (
    <section className="ext-denied-card" role="alert" aria-labelledby="ext-denied-heading">
      <div className="ext-hero-eyebrow">Module 35 · Server-Enforced Access Boundary</div>
      <h1 id="ext-denied-heading" className="ext-denied-title">
        Authorised Extended-Day Duty Required
      </h1>
      <p className="ext-denied-body">
        Access to <strong>{area}</strong> requires an active Module 35 duty assignment in your school and campus scope.
        General school roles (principal, administrator, teacher) do not confer implicit access. This notice does not
        confirm whether any student or programme records exist.
      </p>
      <div className="ext-denied-duties">
        <span className="ext-muted">Permitted duties for this workspace:</span>
        <div className="ext-actions">
          {requiredDuties.map((d) => (
            <span key={d} className="ext-pill ext-pill-neutral">
              {formatDuty(d)}
            </span>
          ))}
        </div>
      </div>
      <div className="ext-actions">
        <Link href="/admin" className="ext-btn ext-btn-secondary ext-btn-sm">
          Return to Command Centre
        </Link>
      </div>
    </section>
  );
}
