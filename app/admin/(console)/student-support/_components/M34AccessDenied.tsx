import Link from "next/link";
import type { DutyRole } from "../_lib/api";

function formatDuty(role: DutyRole): string {
  return role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function M34AccessDenied({
  area,
  workspace,
  requiredDuties,
}: {
  area: string;
  workspace: "student-support" | "safeguarding";
  requiredDuties: readonly DutyRole[];
}) {
  const isSg = workspace === "safeguarding";
  return (
    <section
      className={isSg ? "sg-denied-card" : "sup-denied-card"}
      role="alert"
      aria-labelledby="m34-denied-heading"
    >
      <div className={isSg ? "sg-denied-eyebrow" : "sup-denied-eyebrow"}>
        {isSg
          ? "Restricted Safeguarding · Server-Enforced Boundary"
          : "Student Support & Inclusion · Server-Enforced Boundary"}
      </div>
      <h1 id="m34-denied-heading" className={isSg ? "sg-denied-title" : "sup-denied-title"}>
        Authorised Module 34 Duty Required
      </h1>
      <p className={isSg ? "sg-denied-body" : "sup-denied-body"}>
        Access to <strong>{area}</strong> requires an explicit active Module 34 duty assignment in your school and
        campus scope. General school roles (principal, administrator, teacher) do not confer automatic access. This
        notice does not confirm whether any student record or safeguarding case exists.
      </p>
      <div className={isSg ? "sg-denied-duties" : "sup-denied-duties"}>
        <span className="m34-muted-text">Permitted duties for this workspace:</span>
        <div className="m34-chip-row">
          {requiredDuties.map((d) => (
            <span key={d} className={isSg ? "sg-denied-pill" : "sup-denied-pill"}>
              {formatDuty(d)}
            </span>
          ))}
        </div>
      </div>
      <div className="m34-chip-row">
        <Link href="/admin" className={isSg ? "sg-btn sg-btn-secondary" : "sup-btn sup-btn-secondary"}>
          Return to Command Centre
        </Link>
      </div>
    </section>
  );
}
