import { assertSafeQaCredentialEmail } from "./envGuard";

export type QaRole =
  | "principal"
  | "admin_staff"
  | "accountant"
  | "teacher"
  | "parent"
  | "student"
  | "trustee"
  | "medical_officer"
  | "safeguarding_lead"
  | "sen_coordinator"
  | "cross_tenant_principal"
  | "other_campus_staff";

export interface QaIdentity {
  role: QaRole;
  email: string;
  password: string;
  expectedTenantName?: string;
  expectedCampusName?: string;
}

const ENV_PREFIX: Record<QaRole, string> = {
  principal: "QA_PRINCIPAL",
  admin_staff: "QA_ADMIN_STAFF",
  accountant: "QA_ACCOUNTANT",
  teacher: "QA_TEACHER",
  parent: "QA_PARENT",
  student: "QA_STUDENT",
  trustee: "QA_TRUSTEE",
  medical_officer: "QA_MEDICAL_OFFICER",
  safeguarding_lead: "QA_SAFEGUARDING_LEAD",
  sen_coordinator: "QA_SEN_COORDINATOR",
  cross_tenant_principal: "QA_CROSS_TENANT_PRINCIPAL",
  other_campus_staff: "QA_OTHER_CAMPUS_STAFF",
};

/**
 * Loads synthetic staging credentials strictly from process.env (never .env.local or hardcoded secrets).
 * Enforces the explicit QA_ALLOWED_EMAIL_DOMAINS allowlist via envGuard.
 * Returns null if the role is not configured so specs report BLOCKED cleanly.
 */
export function getQaIdentity(role: QaRole): QaIdentity | null {
  const prefix = ENV_PREFIX[role];
  const email = process.env[`${prefix}_EMAIL`]?.trim();
  const password = process.env[`${prefix}_PASSWORD`]?.trim();
  if (!email || !password) return null;

  assertSafeQaCredentialEmail(email);

  return {
    role,
    email,
    password,
    expectedTenantName: process.env.QA_EXPECTED_TENANT_NAME?.trim() || undefined,
    expectedCampusName: process.env.QA_EXPECTED_CAMPUS_NAME?.trim() || undefined,
  };
}
