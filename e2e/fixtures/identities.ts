export type QaRole =
  | "principal"
  | "admin_staff"
  | "accountant"
  | "teacher"
  | "parent"
  | "student"
  | "trustee";

export interface QaIdentity {
  role: QaRole;
  email: string;
  password: string;
  expectedTenantName?: string;
}

const ENV_PREFIX: Record<QaRole, string> = {
  principal: "QA_PRINCIPAL",
  admin_staff: "QA_ADMIN_STAFF",
  accountant: "QA_ACCOUNTANT",
  teacher: "QA_TEACHER",
  parent: "QA_PARENT",
  student: "QA_STUDENT",
  trustee: "QA_TRUSTEE",
};

const FORBIDDEN_PROD_DOMAINS = ["@dronaiq.in", "@dronaiq.com"];

/**
 * Loads synthetic staging credentials strictly from process.env (never .env.local or hardcoded secrets).
 * Returns null if the role is not configured in the current environment so specs report BLOCKED cleanly.
 */
export function getQaIdentity(role: QaRole): QaIdentity | null {
  const prefix = ENV_PREFIX[role];
  const email = process.env[`${prefix}_EMAIL`]?.trim();
  const password = process.env[`${prefix}_PASSWORD`]?.trim();
  if (!email || !password) return null;

  const lower = email.toLowerCase();
  if (
    process.env.QA_ALLOW_STAGING_DRONAIQ_DOMAIN !== "1" &&
    FORBIDDEN_PROD_DOMAINS.some((d) => lower.endsWith(d)) &&
    !lower.includes("demo") &&
    !lower.includes("qa") &&
    !lower.includes("staging")
  ) {
    throw new Error(
      `Refusing to run QA with potential production account (${email}). Use a dedicated synthetic/staging identity.`,
    );
  }

  return {
    role,
    email,
    password,
    expectedTenantName: process.env.QA_EXPECTED_TENANT_NAME?.trim() || undefined,
  };
}
